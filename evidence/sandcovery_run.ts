// Runs the four Missouri SNAP manual worked examples through the Sandcovery path (the same
// runEngine the hosted app uses) and writes a record with the sandbox, provider and timings.
// The key comes from SANDCOVERY_API_KEY in the environment and is never written anywhere.
//
//   SANDBOX_BACKEND=sandcovery SANDCOVERY_API_KEY=... node evidence/sandcovery_run.ts [out.json]
import { writeFileSync } from "node:fs";
import { runEngine } from "../src/lib/sandbox.ts";
import type { Household } from "../src/lib/types.ts";

// Missouri Family Support Division, "Manually calculating a SNAP budget", Examples 1 to 4 (FY2027).
const MO: [string, Household, number][] = [
  ["MO1", { state: "MO", month: "2026-12", rent_monthly: 550, heating_cooling: true, members: [
    { id: "a", age: 35, earned_income: [{ amount: 720.02, frequency: "monthly" }], other_unearned_monthly: 250 },
    { id: "b", age: 33 }, { id: "c", age: 8 }, { id: "d", age: 5 }] }, 1023],
  ["MO2", { state: "MO", month: "2026-12", rent_monthly: 100, heating_cooling: true, dependent_care_monthly: 216.65, members: [
    { id: "a", age: 40, earned_income: [{ amount: 731, frequency: "monthly" }] },
    { id: "b", age: 45, disabled: true, social_security_monthly: 864 },
    { id: "c", age: 10 }, { id: "d", age: 7 }, { id: "e", age: 3 }] }, 971],
  ["MO3", { state: "MO", month: "2026-12", rent_monthly: 500, heating_cooling: true, members: [
    { id: "a", age: 50, disabled: true, social_security_monthly: 794, medical_monthly: 106.92 },
    { id: "b", age: 48, disabled: true, medical_monthly: 60 }] }, 562],
  ["MO4", { state: "MO", month: "2026-12", rent_monthly: null, heating_cooling: null, homeless: true, homeless_shelter_costs: true, members: [
    { id: "a", age: 40, disabled: true, social_security_monthly: 794, other_unearned_monthly: 234, medical_monthly: 250 },
    { id: "b", age: 12 }, { id: "c", age: 9 }] }, 691],
];

const out = process.argv[2] ?? "evidence/sandcovery-run.json";
const rows = [];
for (const [name, h, want] of MO) {
  const run = await runEngine(h);
  const got = run.result.lines?.find((l) => l.key === "allotment")?.value ?? null;
  rows.push({ example: name, published_allotment: want, engine_allotment: got, match: got === want, sandbox_id: run.sandbox_id, provider: run.provider, seconds: run.seconds });
  console.log(name, "published", want, "engine", got, got === want ? "match" : "MISMATCH", `${run.seconds.toFixed(1)} s`, run.provider);
}
const record = {
  what: "Missouri SNAP manual worked examples 1-4 run through the Sandcovery path of src/lib/sandbox.ts",
  backend: "sandcovery",
  at: new Date().toISOString(),
  engine: "policyengine-us 2.222.14",
  rows,
  all_match: rows.every((r) => r.match),
};
writeFileSync(out, JSON.stringify(record, null, 1) + "\n");
console.log("wrote", out, "all match:", record.all_match);
