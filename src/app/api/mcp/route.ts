import { NextResponse } from "next/server";
import { allowCheck, callerKey, runCheck } from "@/lib/check";
import { WORKER_LINES } from "@/lib/diff";
import type { Comparison } from "@/lib/diff";

// Second Read as an MCP tool over Streamable HTTP, answering with plain JSON (no session, no
// stream): an agent in a caseworker's tools or an eligibility system calls the same check the
// page runs, with the same limits.
export const runtime = "nodejs";
export const maxDuration = 300;

const PROTOCOL = "2025-06-18";
const money = (n: number) => `$${Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const TOOL = {
  name: "second_read",
  title: "Second Read: recheck a SNAP budget",
  description:
    "Rechecks a caseworker's SNAP budget before a supervisor approves it. Reads the household facts from the case note, computes the budget with PolicyEngine-US in a sandbox, and names the first line that differs from the rules, with the regulation and the monthly dollars. Won't compute when the note lacks a fact the budget needs, and says which. It doesn't decide eligibility.",
  inputSchema: {
    type: "object",
    properties: {
      note: { type: "string", description: "The case note, in English or Spanish, up to 6,000 characters." },
      worker: {
        type: "object",
        description: "The caseworker's monthly budget lines in dollars. allotment is required.",
        properties: Object.fromEntries(WORKER_LINES.map((k) => [k, { type: "number", minimum: 0 }])),
        required: ["allotment"],
        additionalProperties: false,
      },
    },
    required: ["note", "worker"],
  },
  annotations: { readOnlyHint: true, openWorldHint: false },
};

type Rpc = { jsonrpc?: string; id?: string | number | null; method?: string; params?: Record<string, unknown> };

const ok = (id: Rpc["id"], result: unknown) => NextResponse.json({ jsonrpc: "2.0", id, result });
const err = (id: Rpc["id"], code: number, message: string) => NextResponse.json({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });
const toolResult = (id: Rpc["id"], text: string, isError: boolean, structured?: unknown) =>
  ok(id, { content: [{ type: "text", text }], isError, ...(structured ? { structuredContent: structured } : {}) });

function summary(body: Record<string, unknown>): string {
  if (body.status === "missing_facts") {
    return `Not computed: the note doesn't give ${(body.missing as string[]).join(", ")}. Ask for it; nothing was approved.`;
  }
  const c = body.comparison as Comparison;
  const head =
    c.direction === "overpaid" ? `Overpaid by ${money(c.allotment_difference ?? 0)} a month.`
    : c.direction === "underpaid" ? `Underpaid by ${money(c.allotment_difference ?? 0)} a month.`
    : c.direction === "correct" ? "The allotment matches the rules."
    : "The allotment couldn't be compared.";
  const root = c.findings.find((f) => f.root);
  if (!root) return c.findings.length ? head : `${head} Every line matches the rules.`;
  return `${head} First wrong line: ${root.label}: caseworker ${money(root.worker)}, rules ${money(root.engine)} (${root.rule}). ${root.explanation}`;
}

export async function POST(req: Request) {
  let msg: Rpc;
  try {
    msg = (await req.json()) as Rpc;
  } catch {
    return err(null, -32700, "Parse error: the body is not JSON.");
  }
  if (Array.isArray(msg) || msg?.jsonrpc !== "2.0" || typeof msg.method !== "string") return err(null, -32600, "Invalid request.");
  // A notification has no id and gets no answer.
  if (msg.id === undefined) return new NextResponse(null, { status: 202 });

  switch (msg.method) {
    case "initialize":
      return ok(msg.id, {
        protocolVersion: PROTOCOL,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "second-read", title: "Second Read", version: "1.0.0" },
        instructions: "Call second_read with a case note and the caseworker's budget lines before a supervisor approves a SNAP case.",
      });
    case "ping":
      return ok(msg.id, {});
    case "tools/list":
      return ok(msg.id, { tools: [TOOL] });
    case "tools/call": {
      const name = msg.params?.name;
      if (name !== TOOL.name) return err(msg.id, -32602, `Unknown tool: ${String(name)}.`);
      if (!allowCheck(callerKey(req))) return toolResult(msg.id, "Too many checks from this address. Try again in a minute.", true);
      const out = await runCheck((msg.params?.arguments ?? {}) as Record<string, unknown>);
      if (out.status !== 200) return toolResult(msg.id, String(out.body.error), true);
      return toolResult(msg.id, summary(out.body), false, out.body);
    }
    default:
      return err(msg.id, -32601, `Method not found: ${msg.method}.`);
  }
}

export async function GET() {
  return new NextResponse("Second Read's MCP endpoint takes POST (Streamable HTTP, JSON responses).", { status: 405, headers: { allow: "POST" } });
}
