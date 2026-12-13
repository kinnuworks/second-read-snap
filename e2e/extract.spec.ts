import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import path from "node:path";

// Hand-written notes in the loose way caseworkers write, not the generator's template.
// Each checks the facts the model pulled out, through the real API.
type Src = { amount: number; frequency: string };
type Member = { id: string; age: number | null; disabled?: boolean; earned_income?: Src[]; social_security_monthly?: number; child_support_paid_monthly?: number; medical_monthly?: number };
type H = { state: string; members: Member[]; rent_monthly: number | null; heating_cooling: boolean | null; dependent_care_monthly?: number };

const worker = { allotment: 0 };
async function extract(request: import("@playwright/test").APIRequestContext, note: string) {
  const r = await request.post("/api/check", { data: { note, worker }, timeout: 300_000 });
  const j = await r.json();
  expect(j.error, j.error).toBeUndefined();
  return { h: j.household as H, status: j.status as string, missing: (j.missing ?? []) as string[] };
}
const allPay = (h: H) => h.members.flatMap((m) => m.earned_income ?? []);

test("every other Friday is biweekly; heat in rent", async ({ request }) => {
  const { h } = await extract(request, "Spoke w/ client Renee (34) re recert, Ohio, Dec 2026. Lives with son Marcus, 6. Works at Kroger, paid every other Friday, last stub $742.18 gross. Rent $795/mo, heat's included in the rent, she pays electric only.");
  expect(h.state).toBe("OH");
  expect(h.members).toHaveLength(2);
  expect(allPay(h)).toEqual([{ amount: 742.18, frequency: "biweekly" }]);
  expect(h.rent_monthly).toBe(795);
  expect(h.heating_cooling).toBe(false);
});

test("weekly pay and SSDI for a disabled member", async ({ request }) => {
  const { h } = await extract(request, "TX household of 3 for 12/2026. Head of household Luis, 47, on SSDI $1,104/month, disabled. Wife Carmen, 44, works part time, paid weekly, about $265 gross a week. Daughter Sofia 15. Rent 900. They pay gas heat separately. Luis pays $80/mo copays for his meds.");
  const luis = h.members.find((m) => m.disabled);
  expect(luis?.social_security_monthly).toBe(1104);
  expect(luis?.medical_monthly).toBe(80);
  expect(allPay(h)).toEqual([{ amount: 265, frequency: "weekly" }]);
  expect(h.heating_cooling).toBe(true);
});

test("twice a month is semimonthly; child support paid", async ({ request }) => {
  const { h } = await extract(request, "Georgia, benefit month Dec 2026. Single adult, Andre, 29. Paid on the 1st and 15th, $1,050 gross each check. Pays court-ordered child support of $310/month for a child who lives with the mother. Rents a room for $500, utilities included.");
  expect(allPay(h)).toEqual([{ amount: 1050, frequency: "semimonthly" }]);
  expect(h.members[0].child_support_paid_monthly).toBe(310);
});

test("rent not stated: won't guess", async ({ request }) => {
  const { status, missing } = await extract(request, "IL, Dec 2026. Mother Dana 38, kids Ty 9 and Bea 4. Dana paid biweekly $880 gross. Pays own heat. Daycare for Bea $420/month.");
  expect(status).toBe("missing_facts");
  expect(missing.join(" ")).toMatch(/rent/);
});

test("two paychecks listed with no job named: both counted, not averaged", async ({ request }) => {
  const { h } = await extract(request, "Recert interview for Aisha, 44, in FL, benefit month 2026-12. Household also includes Eli (16). Aisha is paid weekly, gross $244.91 per paycheck. Aisha is paid weekly, gross $186.18 per paycheck. Rent is $1100.00 a month. They pay their own heating bill.");
  expect(allPay(h).map((s) => s.amount).sort()).toEqual([186.18, 244.91]);
});

test("recent stubs from one job: averaged", async ({ request }) => {
  const { h } = await extract(request, "MO, Dec 2026. Paul, 52, lives alone. Works at one job, the warehouse, paid weekly; his last four stubs were $300, $320, $280 and $300 gross. Rent $650, pays own heat.");
  expect(allPay(h)).toEqual([{ amount: 300, frequency: "weekly" }]);
});

test("Spanish note", async ({ request }) => {
  const { h } = await extract(request, "Entrevista de recertificación, Texas, mes de beneficio diciembre 2026. Jefa de hogar: Guadalupe, 41 años. Vive con sus hijos Mateo (12) y Lucía (8). Guadalupe trabaja en un restaurante y le pagan cada dos semanas, $812.40 brutos por cheque. Paga renta de $875 al mes y paga la calefacción aparte. Guardería para Lucía: $300 al mes.");
  expect(h.state).toBe("TX");
  expect(h.members).toHaveLength(3);
  expect(allPay(h)).toEqual([{ amount: 812.4, frequency: "biweekly" }]);
  expect(h.rent_monthly).toBe(875);
  expect(h.heating_cooling).toBe(true);
  expect(h.dependent_care_monthly).toBe(300);
});

test("pay stub photo: gross for the period and the frequency, not net or year to date", async ({ request }) => {
  const stub = readFileSync(path.join(__dirname, "fixtures", "stub.png")).toString("base64");
  const r = await request.post("/api/check", {
    data: { note: "OH, Dec 2026. Dana, 41, and son Kai, 9. Dana's pay stub is attached. Rent $820, pays own heat.", worker, stubs: [{ media_type: "image/png", data: stub }] },
    timeout: 300_000,
  });
  const j = await r.json();
  expect(j.error, j.error).toBeUndefined();
  expect(allPay(j.household as H)).toEqual([{ amount: 877.3, frequency: "biweekly" }]);
});

test("the public route refuses a malformed budget and a raw household, without calling the model", async ({ request }) => {
  const bad = await request.post("/api/check", { data: { note: "OH, Dec 2026. Dana, 41.", worker: { earned_income: "898" } } });
  expect(bad.status()).toBe(400);
  const raw = await request.post("/api/check", { data: { household: { state: "OH", members: [] }, worker: {} } });
  expect(raw.status()).toBe(400);
});
