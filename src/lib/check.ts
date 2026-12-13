import { compare } from "@/lib/diff";
import { extractHousehold, type StubImage } from "@/lib/extract";
import { runEngine, SandboxError } from "@/lib/sandbox";
import type { WorkerBudget } from "@/lib/types";
import { checkHousehold, checkWorker, RateLimiter } from "@/lib/guard";
import { randomUUID } from "node:crypto";

const DEFAULT_MONTH = "2026-12";

// The endpoints are public and every call spends a model call and sandbox time. The live replay
// on the test results page sends up to 24 checks at once, so a minute allows a little more.
// The page's route and the MCP tool share these limits.
const perMinute = new RateLimiter(Number(process.env.RATE_PER_MIN ?? 40), 60_000);
const perDay = new RateLimiter(Number(process.env.RATE_PER_DAY ?? 400), 86_400_000);

export function callerKey(req: Request): string {
  return (
    req.headers.get("cf-connecting-ip") ||
    req.headers.get("x-forwarded-for")?.split(",")[0].trim() ||
    req.headers.get("x-real-ip") ||
    "local"
  );
}

/** False when this caller has used up its checks for the minute or the day. */
export function allowCheck(caller: string): boolean {
  return caller === "local" || (perMinute.take(caller) && perDay.take(caller));
}

export interface CheckRequest {
  note?: unknown;
  stubs?: StubImage[];
  worker?: unknown;
}

export interface CheckOutcome {
  status: number;
  body: Record<string, unknown>;
}

const fail = (status: number, error: string): CheckOutcome => ({ status, body: { error } });

/** The whole check: validate, read the note, run the rules in the sandbox, compare. */
export async function runCheck(input: CheckRequest): Promise<CheckOutcome> {
  if (typeof input?.note !== "string" || !input.note.trim()) return fail(400, "Send a case note and the caseworker's budget.");
  const note = input.note;
  const workerProblem = checkWorker(input.worker);
  if (workerProblem) return fail(400, `Caseworker's budget: ${workerProblem}.`);
  const worker = input.worker as WorkerBudget;
  if (note.length > 6000) return fail(400, "The case note is longer than 6,000 characters.");

  const stubs = input.stubs ?? [];
  const types = ["image/png", "image/jpeg", "image/webp", "image/gif"];
  if (!Array.isArray(stubs) || stubs.length > 4 || stubs.some((s) => !types.includes(s?.media_type) || typeof s.data !== "string" || !/^[A-Za-z0-9+/=]+$/.test(s.data)) || stubs.reduce((n, s) => n + s.data.length, 0) > 4_000_000) {
    // The host caps a request at 4.5 MB, so the images together stay under about 3 MB.
    return fail(400, "Pay stubs: up to 4 images (PNG, JPEG, WebP or GIF), about 3 MB in all.");
  }

  const started = Date.now();
  try {
    const ex = await extractHousehold(note, DEFAULT_MONTH, stubs);
    const household = ex.household;
    const extraction = { missing: ex.missing, model: ex.model };
    household.month = household.month ?? DEFAULT_MONTH;
    const householdProblem = checkHousehold(household);
    if (householdProblem) return fail(422, `The facts read from this note can't be checked: ${householdProblem}. Nothing was approved.`);

    const run = await runEngine(household);
    const sandbox = { backend: run.backend, id: run.sandbox_id, provider: run.provider, network: run.network, seconds: run.seconds };
    // Only a fact the budget needs stops the check. Other gaps the model noticed are shown, not blocking.
    if (run.result.status === "missing_facts") {
      return { status: 200, body: { status: "missing_facts", missing: run.result.missing ?? [], household, extraction, sandbox, seconds: (Date.now() - started) / 1000 } };
    }
    const comparison = compare(household, worker, run.result);
    return { status: 200, body: { status: "checked", household, extraction, engine: run.result, comparison, sandbox, seconds: (Date.now() - started) / 1000 } };
  } catch (e) {
    // Details stay in the server log; the caller gets a plain message and a reference.
    const ref = randomUUID().slice(0, 8);
    console.error(`check ${ref}:`, e);
    const where = e instanceof SandboxError ? "The rules engine's sandbox" : "Reading the note";
    return fail(502, `${where} failed (reference ${ref}). Nothing was approved; try again.`);
  }
}
