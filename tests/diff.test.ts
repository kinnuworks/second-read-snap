// The comparison against seeded cases with one planted error each (building slice, seeds 0-49).
// Run: node --test tests/diff.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { compare, explain } from "../src/lib/diff.ts";
import type { EngineResult, Household, WorkerBudget } from "../src/lib/types.ts";

type Case = { seed: number; household: Household; worker: WorkerBudget; engine: EngineResult; engine_allotment: number; error: { type: string; line: string } | null };
const cases: Case[] = JSON.parse(readFileSync(new URL("../evidence/cases-dev.json", import.meta.url), "utf8")).cases;

test("there are error cases and clean cases to test", () => {
  assert.ok(cases.filter((c) => c.error).length >= 20);
  assert.ok(cases.filter((c) => !c.error).length >= 5);
});

for (const c of cases) {
  test(`seed ${c.seed}: ${c.error ? c.error.type : "clean"}`, () => {
    const r = compare(c.household, c.worker, c.engine);
    if (!c.error) {
      assert.equal(r.findings.length, 0, "a correct budget gets no findings");
      assert.equal(r.direction, "correct");
      return;
    }
    const root = r.findings.find((f) => f.root);
    assert.ok(root, "a planted error is found");
    assert.equal(root!.key, c.error.line, "the first wrong line is the planted one");
    assert.ok(root!.rule.startsWith("7 CFR"), "it cites the rule");
    assert.ok(root!.explanation.length > 10);
    const diff = (c.worker.allotment ?? 0) - c.engine_allotment;
    if (Math.abs(diff) > 1) {
      assert.equal(r.direction, diff > 0 ? "overpaid" : "underpaid");
      assert.ok(Math.abs((r.allotment_difference ?? 0) - diff) <= 1);
    }
  });
}

// Bug check 13 Dec (9f43aff): a zero on a line that isn't a deduction was called "This deduction was left out".
test("a zero on an income, net income or allotment line isn't called a deduction", () => {
  const h = { state: "OH", month: "2026-12", rent_monthly: 800, heating_cooling: true, members: [{ id: "A", age: 30 }] } as Household;
  for (const key of ["gross_income", "unearned_income", "net_income", "allotment"]) {
    assert.doesNotMatch(explain(key, 0, 500, h), /deduction/i, key);
  }
  assert.match(explain("dependent_care_deduction", 0, 200, h), /deduction was left out/);
});

test("an allotment above the household's maximum is a finding, even by $1", () => {
  const c = cases.find((x) => !x.error)!;
  const max = c.engine.lines!.find((l) => l.key === "max_allotment")!.value;
  const lines = c.engine.lines!.map((l) => (l.key === "allotment" ? { ...l, value: max } : l));
  const r = compare(c.household, { ...c.worker, allotment: max + 1 }, { ...c.engine, lines });
  assert.equal(r.direction, "overpaid");
  assert.equal(r.allotment_difference, 1);
  assert.ok(r.findings.some((f) => f.key === "allotment"));
});

test("a $1 allotment difference under the maximum is rounding, not a finding", () => {
  const v = (x: Case, k: string) => x.engine.lines!.find((l) => l.key === k)!.value;
  const c = cases.find((x) => !x.error && v(x, "allotment") < v(x, "max_allotment"))!;
  const ea = c.engine.lines!.find((l) => l.key === "allotment")!.value;
  const r = compare(c.household, { ...c.worker, allotment: ea + 1 }, c.engine);
  assert.equal(r.direction, "correct");
});
