import type { EngineResult, Finding, Household, WorkerBudget } from "./types";

/** Lines a caseworker enters, in the order the budget is worked out. */
export const WORKER_LINES = [
  "earned_income",
  "unearned_income",
  "gross_income",
  "earned_income_deduction",
  "standard_deduction",
  "dependent_care_deduction",
  "child_support_deduction",
  "medical_deduction",
  "utility_allowance",
  "excess_shelter_deduction",
  "net_income",
  "allotment",
] as const;

/** Rounding tolerance: net income is rounded to the dollar, so one dollar is not an error. */
export const TOLERANCE = 1;
/** An allotment above the household's maximum can't be right, so the $1 rounding allowance doesn't apply there. */
const overMax = (key: string, w: number, max: number | undefined) => key === "allotment" && max != null && w > max;

const FACTORS: Record<string, number> = { weekly: 4.3, biweekly: 2.15, semimonthly: 2, monthly: 1 };
const COMMON_WRONG: Record<string, number[]> = { weekly: [4, 4.33], biweekly: [2, 2.17], semimonthly: [2.15], monthly: [] };

const money = (n: number) => `$${n.toFixed(2)}`;

/** A plain reason for the first wrong line, worked out from the numbers, never guessed. */
export function explain(key: string, worker: number, engine: number, h: Household): string {
  if (key === "earned_income") {
    for (const m of h.members) {
      for (const src of m.earned_income ?? []) {
        if (src.amount == null || !src.frequency) continue;
        const right = FACTORS[src.frequency];
        for (const wrong of COMMON_WRONG[src.frequency] ?? []) {
          if (Math.abs(engine - worker - src.amount * (right - wrong)) < 1) {
            return `${src.frequency} pay of ${money(src.amount)} was converted ×${wrong} instead of ×${right}. Monthly earned income should be ${money(engine)}, not ${money(worker)}.`;
          }
        }
      }
    }
    return worker < engine
      ? `Earned income is ${money(engine - worker)} less than the converted pay: an income source may be left out.`
      : `Earned income is ${money(worker - engine)} more than the converted pay.`;
  }
  if (worker === 0 && engine > 0) {
    if (key.endsWith("_deduction") || key === "utility_allowance") return `This deduction was left out. The household qualifies for ${money(engine)}.`;
    if (key === "unearned_income" || key === "gross_income") return `Income on this line was left out: the rules count ${money(engine)}.`;
    return `The budget has $0.00 here; the rules give ${money(engine)}.`;
  }
  if (key === "utility_allowance")
    return `The state's allowance for this household is ${money(engine)}; the budget used ${money(worker)}. Heating or cooling costs qualify a household for the full standard utility allowance.`;
  if (key === "standard_deduction") return `The standard deduction for this household size is ${money(engine)}, not ${money(worker)}.`;
  if (key === "excess_shelter_deduction" && worker < engine)
    return `The shelter deduction was capped at ${money(worker)}, but this household has an elderly or disabled member, so the full ${money(engine)} is allowed.`;
  if (key === "excess_shelter_deduction" && worker > engine)
    return `The shelter deduction is capped at ${money(engine)} for a household with no elderly or disabled member.`;
  return `The rules give ${money(engine)} for this line; the budget has ${money(worker)}.`;
}

export interface Comparison {
  findings: Finding[];
  allotment_difference: number | null;
  direction: "overpaid" | "underpaid" | "correct" | "unknown";
}

export function compare(h: Household, worker: WorkerBudget, run: EngineResult): Comparison {
  const byKey = new Map((run.lines ?? []).map((l) => [l.key, l]));
  const findings: Finding[] = [];
  for (const key of WORKER_LINES) {
    const w = worker[key];
    const line = byKey.get(key);
    if (w == null || !line) continue;
    const d = Math.round((w - line.value) * 100) / 100;
    if (Math.abs(d) > TOLERANCE || (d !== 0 && overMax(key, w, byKey.get("max_allotment")?.value))) {
      findings.push({
        key,
        label: line.label,
        worker: w,
        engine: line.value,
        difference: d,
        rule: line.rule,
        root: findings.length === 0,
        explanation: "",
      });
    }
  }
  // Only the first wrong line is a cause; the lines after it differ because of it.
  for (const f of findings) {
    f.explanation = f.root ? explain(f.key, f.worker, f.engine, h) : "Follows from the first wrong line.";
  }
  const wa = worker["allotment"];
  const ea = byKey.get("allotment")?.value;
  if (wa == null || ea == null) return { findings, allotment_difference: null, direction: "unknown" };
  const diff = Math.round((wa - ea) * 100) / 100;
  return {
    findings,
    allotment_difference: diff,
    direction: Math.abs(diff) <= TOLERANCE && !overMax("allotment", wa, byKey.get("max_allotment")?.value) ? "correct" : diff > 0 ? "overpaid" : "underpaid",
  };
}
