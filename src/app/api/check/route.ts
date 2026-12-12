import { NextResponse } from "next/server";
import { compare } from "@/lib/diff";
import { extractHousehold, type StubImage } from "@/lib/extract";
import { runEngine, SandboxError } from "@/lib/sandbox";
import type { WorkerBudget } from "@/lib/types";
import { checkHousehold, checkWorker, RateLimiter } from "@/lib/guard";
import { randomUUID } from "node:crypto";

export const runtime = "nodejs";
export const maxDuration = 300;

const DEFAULT_MONTH = "2026-12";

// The endpoint is public and every call spends a model call and sandbox time. The live replay
// on the test results page sends up to 24 checks at once, so a minute allows a little more.
const perMinute = new RateLimiter(Number(process.env.RATE_PER_MIN ?? 40), 60_000);
const perDay = new RateLimiter(Number(process.env.RATE_PER_DAY ?? 400), 86_400_000);

function callerKey(req: Request): string {
  return (
    req.headers.get("cf-connecting-ip") ||
    req.headers.get("x-forwarded-for")?.split(",")[0].trim() ||
    req.headers.get("x-real-ip") ||
    "local"
  );
}

interface CheckRequest {
  note?: string;
  stubs?: StubImage[];
  worker: WorkerBudget;
}

export async function POST(req: Request) {
  const caller = callerKey(req);
  if (caller !== "local" && (!perMinute.take(caller) || !perDay.take(caller))) {
    return NextResponse.json({ error: "Too many checks from this address. Try again in a minute." }, { status: 429 });
  }
  let body: CheckRequest;
  try {
    body = (await req.json()) as CheckRequest;
  } catch {
    return NextResponse.json({ error: "The request body is not JSON." }, { status: 400 });
  }
  if (typeof body?.note !== "string" || !body.note.trim()) {
    return NextResponse.json({ error: "Send a case note and the caseworker's budget." }, { status: 400 });
  }
  const workerProblem = checkWorker(body.worker);
  if (workerProblem) return NextResponse.json({ error: `Caseworker's budget: ${workerProblem}.` }, { status: 400 });
  if (body.note.length > 6000) {
    return NextResponse.json({ error: "The case note is longer than 6,000 characters." }, { status: 400 });
  }

  const stubs = body.stubs ?? [];
  const types = ["image/png", "image/jpeg", "image/webp", "image/gif"];
  if (!Array.isArray(stubs) || stubs.length > 4 || stubs.some((s) => !types.includes(s?.media_type) || typeof s.data !== "string" || !/^[A-Za-z0-9+/=]+$/.test(s.data)) || stubs.reduce((n, s) => n + s.data.length, 0) > 4_000_000) {
    // The host caps a request at 4.5 MB, so the images together stay under about 3 MB.
    return NextResponse.json({ error: "Pay stubs: up to 4 images (PNG, JPEG, WebP or GIF), about 3 MB in all." }, { status: 400 });
  }

  const started = Date.now();
  try {
    const ex = await extractHousehold(body.note, DEFAULT_MONTH, stubs);
    const household = ex.household;
    const extraction = { missing: ex.missing, model: ex.model };
    household.month = household.month ?? DEFAULT_MONTH;
    const householdProblem = checkHousehold(household);
    if (householdProblem) {
      return NextResponse.json({ error: `The facts read from this note can't be checked: ${householdProblem}. Nothing was approved.` }, { status: 422 });
    }

    const run = await runEngine(household);
    // Only a fact the budget needs stops the check. Other gaps the model noticed are shown, not blocking.
    if (run.result.status === "missing_facts") {
      return NextResponse.json({
        status: "missing_facts",
        missing: run.result.missing ?? [],
        household,
        extraction,
        sandbox: { backend: run.backend, id: run.sandbox_id, provider: run.provider, network: run.network, seconds: run.seconds },
        seconds: (Date.now() - started) / 1000,
      });
    }
    const comparison = compare(household, body.worker, run.result);
    return NextResponse.json({
      status: "checked",
      household,
      extraction,
      engine: run.result,
      comparison,
      sandbox: { backend: run.backend, id: run.sandbox_id, provider: run.provider, network: run.network, seconds: run.seconds },
      seconds: (Date.now() - started) / 1000,
    });
  } catch (e) {
    // Details stay in the server log; the page gets a plain message and a reference.
    const ref = randomUUID().slice(0, 8);
    console.error(`check ${ref}:`, e);
    const where = e instanceof SandboxError ? "The rules engine's sandbox" : "Reading the note";
    return NextResponse.json({ error: `${where} failed (reference ${ref}). Nothing was approved; try again.` }, { status: 502 });
  }
}
