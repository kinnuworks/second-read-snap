import { NextResponse } from "next/server";
import { allowCheck, callerKey, runCheck, type CheckRequest } from "@/lib/check";

export const runtime = "nodejs";
export const maxDuration = 300;

export async function POST(req: Request) {
  if (!allowCheck(callerKey(req))) {
    return NextResponse.json({ error: "Too many checks from this address. Try again in a minute." }, { status: 429 });
  }
  let body: CheckRequest;
  try {
    body = (await req.json()) as CheckRequest;
  } catch {
    return NextResponse.json({ error: "The request body is not JSON." }, { status: 400 });
  }
  const out = await runCheck(body);
  return NextResponse.json(out.body, { status: out.status });
}
