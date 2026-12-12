// Runs Set B through Second Read end to end and through the same AI model alone (the baseline).
// Usage: node --env-file=.env.local evidence/run_eval.mjs evidence/cases-test.json evidence/results-test
// Needs the app running (E2E_URL or http://localhost:3000): each case goes through POST /api/check,
// the same path the live app uses (model extraction, engine in a sandbox, comparison).
import Anthropic from "@anthropic-ai/sdk";
import { firstJsonObject } from "../src/lib/json.ts";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

const [casesFile, outDir] = process.argv.slice(2);
const BASE = process.env.E2E_URL ?? "http://localhost:3000";
const MODEL = process.env.EXTRACT_MODEL ?? "claude-sonnet-5-5";
const CONCURRENCY = Number(process.env.EVAL_CONCURRENCY ?? 4);
const LABELS = {
  earned_income: "Earned income (monthly)", unearned_income: "Unearned income", gross_income: "Gross income",
  earned_income_deduction: "20% earned income deduction", standard_deduction: "Standard deduction",
  dependent_care_deduction: "Dependent care deduction", child_support_deduction: "Child support deduction",
  medical_deduction: "Excess medical deduction", utility_allowance: "Utility allowance",
  excess_shelter_deduction: "Excess shelter deduction", net_income: "Net income", allotment: "Monthly allotment",
};
const template = readFileSync(new URL("./baseline_prompt.md", import.meta.url), "utf8");
const keys = [process.env.ANTHROPIC_API_KEY, process.env.ANTHROPIC_API_KEY_BACKUP].filter(Boolean);
const { cases } = JSON.parse(readFileSync(casesFile, "utf8"));
mkdirSync(outDir, { recursive: true });

async function model(prompt) {
  let last;
  for (const apiKey of keys) {
    try {
      const m = await new Anthropic({ apiKey }).messages.create({ model: MODEL, max_tokens: 4000, messages: [{ role: "user", content: prompt }] });
      return m.content.filter((b) => b.type === "text").map((b) => b.text).join("");
    } catch (e) {
      last = e;
      if (![400, 401, 402, 403].includes(e.status)) throw e;
    }
  }
  throw last;
}

async function ours(c) {
  const r = await fetch(`${BASE}/api/check`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ note: c.note, worker: c.worker }) });
  const j = await r.json();
  if (j.error) return { status: "error", error: j.error };
  if (j.status === "missing_facts") return { status: "missing_facts", missing: j.missing };
  const root = j.comparison.findings.find((f) => f.root);
  return { status: "checked", line: root?.key ?? null, flagged: j.comparison.findings.length > 0, direction: j.comparison.direction, seconds: j.seconds };
}

async function baseline(c) {
  const budget = Object.keys(LABELS).filter((k) => c.worker[k] != null).map((k) => `${k}: ${LABELS[k]} = ${c.worker[k]}`).join("\n");
  const text = await model(template.replace("{{BUDGET}}", budget).replace("{{NOTE}}", c.note));
  let a;
  try {
    a = firstJsonObject(text);
  } catch {
    return { status: "no_json", raw: text.slice(0, 300) };
  }
  return { status: "checked", line: a.verdict === "error" ? a.wrong_line : null, flagged: a.verdict === "error", reason: a.reason };
}

const rows = new Array(cases.length);
let next = 0;
async function worker() {
  while (next < cases.length) {
    const i = next++;
    const c = cases[i];
    const [o, b] = await Promise.all([ours(c).catch((e) => ({ status: "error", error: String(e) })), baseline(c).catch((e) => ({ status: "error", error: String(e) }))]);
    rows[i] = { seed: c.seed, error_type: c.error?.type ?? "", planted_line: c.error?.line ?? "", ours: o, base: b };
    process.stdout.write(`${c.seed} ${c.error?.type ?? "clean"} ours=${o.line ?? o.status} base=${b.line ?? b.status}\n`);
  }
}
await Promise.all(Array.from({ length: CONCURRENCY }, worker));
writeFileSync(`${outDir}/rows.json`, JSON.stringify(rows, null, 1));

// Scoring, as evidence/EVAL_PLAN.md fixes it: detection = the flagged line is the planted one;
// a false alarm = any flag on a correct budget. An abstention or a run error counts as a miss.
const yn = (b) => (b ? "yes" : "no");
const csv = ["seed,error_type,planted_line,ours_line,ours_status,base_line,base_status,ours_hit,base_hit,ours_false_alarm,base_false_alarm"];
for (const r of rows) {
  const err = !!r.planted_line;
  csv.push([r.seed, r.error_type, r.planted_line, r.ours.line ?? "", r.ours.status, r.base.line ?? "", r.base.status,
    err ? yn(r.ours.line === r.planted_line) : "", err ? yn(r.base.line === r.planted_line) : "",
    err ? "" : yn(!!r.ours.flagged), err ? "" : yn(!!r.base.flagged)].join(","));
}
writeFileSync(`${outDir}/scores.csv`, csv.join("\n") + "\n");
const errRows = rows.filter((r) => r.planted_line), clean = rows.filter((r) => !r.planted_line);
const k = (f) => errRows.filter(f).length, kc = (f) => clean.filter(f).length;
const iv = (...a) => execFileSync("python3", ["-I", new URL("./interval.py", import.meta.url).pathname, ...a.map(String)], { encoding: "utf8" }).trim();
const summary = {
  cases: rows.length, error_cases: errRows.length, clean_cases: clean.length, model: "an AI model (same for both)",
  ours_detection: `${k((r) => r.ours.line === r.planted_line)}/${errRows.length}`, ours_detection_interval: iv("wilson", k((r) => r.ours.line === r.planted_line), errRows.length),
  base_detection: `${k((r) => r.base.line === r.planted_line)}/${errRows.length}`, base_detection_interval: iv("wilson", k((r) => r.base.line === r.planted_line), errRows.length),
  detection_difference_interval: iv("diff", `${outDir}/scores.csv`, "ours_hit", "base_hit"),
  ours_false_alarms: `${kc((r) => r.ours.flagged)}/${clean.length}`, ours_false_alarm_interval: iv("wilson", kc((r) => r.ours.flagged), clean.length),
  base_false_alarms: `${kc((r) => r.base.flagged)}/${clean.length}`, base_false_alarm_interval: iv("wilson", kc((r) => r.base.flagged), clean.length),
  ours_abstained: rows.filter((r) => r.ours.status === "missing_facts").length, ours_errors: rows.filter((r) => r.ours.status === "error").length,
  base_errors: rows.filter((r) => r.base.status !== "checked").length,
};
writeFileSync(`${outDir}/summary.json`, JSON.stringify(summary, null, 1));
console.log(JSON.stringify(summary, null, 1));
