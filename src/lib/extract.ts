import Anthropic from "@anthropic-ai/sdk";
import { firstJsonObject } from "./json";
import type { Household } from "./types";

/**
 * Reads a case note into Second Read's household facts. The model only reads; it never
 * computes a number. Anything the note doesn't say stays null and is listed as missing.
 */

export const EXTRACT_MODEL = process.env.EXTRACT_MODEL ?? "claude-sonnet-5-5";

const SCHEMA = `{
  "state": "two-letter state code or null",
  "month": "YYYY-MM of the benefit month, or null",
  "members": [
    {
      "id": "short name",
      "age": number or null,
      "disabled": true if the note says the person is disabled or gets SSI/SSDI, else false,
      "earned_income": [{"amount": gross amount of ONE paycheck as written, "frequency": "weekly" | "biweekly" | "semimonthly" | "monthly" or null}],
      "social_security_monthly": monthly Social Security / SSDI amount or 0,
      "other_unearned_monthly": other unearned income per month (child support received, unemployment) or 0,
      "medical_monthly": out-of-pocket medical costs per month (count only for elderly or disabled members) or 0,
      "child_support_paid_monthly": court-ordered child support this person pays per month or 0
    }
  ],
  "homeless": true if the household has no fixed home (shelter, car, staying with others temporarily), else false,
  "homeless_shelter_costs": for a homeless household, true if it pays any shelter costs (motel nights, a share of someone's rent), false if none, null if not said; omit otherwise,
  "rent_monthly": rent or mortgage per month (0 for a homeless household with no stated amount), or null,
  "heating_cooling": true if the household pays for heating or cooling separately, false if it doesn't, null if not said,
  "utility_bills": number of separate utility bills (other than heating/cooling) the household pays, or null,
  "dependent_care_monthly": child or dependent care cost per month or 0,
  "missing": ["each fact the budget needs that the note does not state"]
}`;

const PROMPT = (note: string, month: string) => `You read SNAP case notes for an eligibility supervisor.
Extract the household facts from the note below into this JSON shape:
${SCHEMA}

Rules:
- Copy amounts exactly as the note states them. Do not convert pay to monthly; give each paycheck amount and its pay frequency.
- Each separately stated pay line is its own income source: list every one in "earned_income", even for the same person and the same frequency. Average amounts only when the note says they are recent paychecks from ONE job (for example "last four stubs were ..."); then give one source with the average.
- Pay stub images, if attached, come before the note. From each stub take the GROSS pay for that one pay period (not net pay, not year to date) and the pay frequency (printed, or from the pay period dates), as one income source for the person the note names.
- If a fact is not in the note or the stubs, use null and add it to "missing". Never guess.
- If the note gives no benefit month, use "${month}".
- Answer with the JSON only.

CASE NOTE:
${note}`;

export interface Extraction {
  household: Household;
  missing: string[];
  model: string;
}

export type StubImage = { media_type: "image/png" | "image/jpeg" | "image/webp" | "image/gif"; data: string };

export async function extractHousehold(note: string, defaultMonth: string, stubs: StubImage[] = []): Promise<Extraction> {
  // The main key first; the backup key takes over when the main one is refused or out of credit.
  const keys = [process.env.ANTHROPIC_API_KEY, process.env.ANTHROPIC_API_KEY_BACKUP].filter(Boolean) as string[];
  if (!keys.length) throw new Error("no model key is set (ANTHROPIC_API_KEY)");
  let msg: Anthropic.Message | null = null;
  let lastError: unknown = null;
  for (const apiKey of keys) {
    try {
      msg = await new Anthropic({ apiKey, maxRetries: 6 }).messages.create({
        model: EXTRACT_MODEL,
        max_tokens: 4000,
        messages: [
          {
            role: "user",
            content: [
              ...stubs.map((s) => ({ type: "image" as const, source: { type: "base64" as const, media_type: s.media_type, data: s.data } })),
              { type: "text" as const, text: PROMPT(note, defaultMonth) },
            ],
          },
        ],
      });
      break;
    } catch (e) {
      lastError = e;
      const status = (e as { status?: number }).status;
      // Out of credit comes back as a 400; any other 400 is the request itself, so don't retry it on the backup key.
      const outOfCredit = status === 400 && /credit/i.test((e as Error).message ?? "");
      if (status !== 401 && status !== 402 && status !== 403 && !outOfCredit) throw e;
    }
  }
  if (!msg) throw new Error(`the model call failed: ${(lastError as Error)?.message ?? "unknown"}`);
  const text = msg.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
  const parsed = firstJsonObject(text) as Household & { missing?: string[] };
  const missing = parsed.missing ?? [];
  delete (parsed as { missing?: string[] }).missing;
  return { household: parsed, missing, model: EXTRACT_MODEL };
}
