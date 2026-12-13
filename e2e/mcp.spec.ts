import { expect, test } from "@playwright/test";
import samples from "../src/lib/samples.json" with { type: "json" };

// Second Read as an MCP tool (Streamable HTTP, JSON responses): another agent, such as a
// caseworker's assistant or an eligibility system, calls the same check the page runs.
const rpc = (id: number, method: string, params: object = {}) => ({ jsonrpc: "2.0", id, method, params });
const headers = { accept: "application/json, text/event-stream" };

test("MCP: initialize, list the tool, and check a case through it", async ({ request }) => {
  const init = await (await request.post("/api/mcp", { headers, data: rpc(1, "initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "e2e", version: "1" } }) })).json();
  expect(init.result.serverInfo.name).toBe("second-read");
  expect(init.result.capabilities.tools).toBeDefined();

  const note = await request.post("/api/mcp", { headers, data: { jsonrpc: "2.0", method: "notifications/initialized" } });
  expect(note.status()).toBe(202);

  const list = await (await request.post("/api/mcp", { headers, data: rpc(2, "tools/list") })).json();
  const tool = list.result.tools.find((t: { name: string }) => t.name === "second_read");
  expect(tool.inputSchema.required).toEqual(["note", "worker"]);

  const c = samples.find((s) => s.id === "case-3")!;
  const call = await (await request.post("/api/mcp", { headers, timeout: 300_000, data: rpc(3, "tools/call", { name: "second_read", arguments: { note: c.note, worker: c.worker } }) })).json();
  expect(call.result.isError).toBe(false);
  expect(call.result.structuredContent.comparison.direction).toBe("overpaid");
  expect(call.result.structuredContent.comparison.allotment_difference).toBe(200);
  expect(call.result.content[0].text).toContain("Overpaid by $200.00 a month");
  expect(call.result.content[0].text).toContain("7 CFR 273.9(b)");
});

test("MCP: a bad budget comes back as a tool error, and an unknown method as a JSON-RPC error", async ({ request }) => {
  const bad = await (await request.post("/api/mcp", { headers, data: rpc(4, "tools/call", { name: "second_read", arguments: { note: "OH, Dec 2026. Dana, 41.", worker: { allotment: -5 } } }) })).json();
  expect(bad.result.isError).toBe(true);
  expect(bad.result.content[0].text).toContain("can't be negative");
  const unknown = await (await request.post("/api/mcp", { headers, data: rpc(5, "nope") })).json();
  expect(unknown.error.code).toBe(-32601);
});
