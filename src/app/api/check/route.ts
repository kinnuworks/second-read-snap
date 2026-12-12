import { NextResponse } from "next/server";
import { compare } from "@/lib/diff";
import { extractHousehold, type StubImage } from "@/lib/extract";
import { runEngine, SandboxError } from "@/lib/sandbox";
import type { Household, WorkerBudget } from "@/lib/types";

export const runtime = "nodejs";
export const maxDuration = 300;

const DEFAULT_MONTH = "2026-12";

interface CheckRequest {
  note?: string;
  stubs?: StubImage[];
  household?: Household;
  worker: WorkerBudget;
}

export async function POST(req: Request) {
  let body: CheckRequest;
  try {
    body = (await req.json()) as CheckRequest;
  } catch {
    return NextResponse.json({ error: "The request body is not JSON." }, { status: 400 });
  }
  if (!body.worker || (!body.note && !body.household)) {
    return NextResponse.json({ error: "Send the caseworker's budget and either a case note or a household." }, { status: 400 });
  }
  if (body.note && body.note.length > 6000) {
    return NextResponse.json({ error: "The case note is longer than 6,000 characters." }, { status: 400 });
  }

  const stubs = body.stubs ?? [];
  const types = ["image/png", "image/jpeg", "image/webp", "image/gif"];
  if (!Array.isArray(stubs) || stubs.length > 4 || stubs.some((s) => !types.includes(s?.media_type) || typeof s.data !== "string") || stubs.reduce((n, s) => n + s.data.length, 0) > 4_000_000) {
    // The host caps a request at 4.5 MB, so the images together stay under about 3 MB.
    return NextResponse.json({ error: "Pay stubs: up to 4 images (PNG, JPEG, WebP or GIF), about 3 MB in all." }, { status: 400 });
  }

  const started = Date.now();
  try {
    let household = body.household;
    let extraction: { missing: string[]; model: string } | null = null;
    if (!household) {
      const ex = await extractHousehold(body.note!, DEFAULT_MONTH, stubs);
      household = ex.household;
      extraction = { missing: ex.missing, model: ex.model };
    }
    household.month = household.month ?? DEFAULT_MONTH;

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
    const where = e instanceof SandboxError ? "sandbox" : "check";
    return NextResponse.json({ error: `The ${where} failed: ${(e as Error).message}` }, { status: 502 });
  }
}
