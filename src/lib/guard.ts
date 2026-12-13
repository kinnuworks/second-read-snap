// Input checks for the public /api/check route. The model's extracted household passes through
// checkHousehold before it reaches the engine, so a note written to make the model return a
// huge or strange household is refused here instead of stalling the shared engine worker.
import { WORKER_LINES } from "./diff.ts";

const STATES = new Set(
  "AL AK AZ AR CA CO CT DE DC FL GA GU HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA VI WA WV WI WY".split(" "),
);
const FREQUENCIES = new Set(["weekly", "biweekly", "semimonthly", "monthly"]);
const MAX_MEMBERS = 12;
const MAX_PAY_LINES = 8;
const MAX_MONEY = 100_000;

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);

function money(v: unknown, name: string, nullable = true): string | null {
  if (v === undefined || (nullable && v === null)) return null;
  if (typeof v !== "number" || !Number.isFinite(v) || v < 0 || v > MAX_MONEY) return `${name} must be an amount from 0 to ${MAX_MONEY}`;
  return null;
}

function flag(v: unknown, name: string): string | null {
  if (v === undefined || v === null || typeof v === "boolean") return null;
  return `${name} must be true or false`;
}

/** Returns null when the household is acceptable, or the first problem found. */
export function checkHousehold(h: unknown): string | null {
  if (!isObj(h)) return "household must be an object";
  if (h.state !== null && h.state !== undefined && (typeof h.state !== "string" || !STATES.has(h.state))) return "state must be a two-letter US state or territory code";
  if (h.month !== null && h.month !== undefined && (typeof h.month !== "string" || !/^20\d\d-(0[1-9]|1[0-2])$/.test(h.month))) return "month must look like 2026-12";
  for (const k of ["rent_monthly", "dependent_care_monthly"]) {
    const e = money(h[k], k);
    if (e) return e;
  }
  if (h.utility_bills !== undefined && h.utility_bills !== null && (typeof h.utility_bills !== "number" || !Number.isInteger(h.utility_bills) || h.utility_bills < 0 || h.utility_bills > 10)) return "utility_bills must be a count from 0 to 10";
  for (const k of ["heating_cooling", "homeless", "homeless_shelter_costs"]) {
    const e = flag(h[k], k);
    if (e) return e;
  }
  if (!Array.isArray(h.members) || h.members.length < 1 || h.members.length > MAX_MEMBERS) return `members must list 1 to ${MAX_MEMBERS} people`;
  for (const m of h.members) {
    if (!isObj(m)) return "each member must be an object";
    if (typeof m.id !== "string" || !/^[\p{L}\p{N} _.'-]{1,40}$/u.test(m.id)) return "each member id must be a short name";
    if (m.age !== null && m.age !== undefined && (typeof m.age !== "number" || !Number.isInteger(m.age) || m.age < 0 || m.age > 120)) return "age must be a whole number from 0 to 120";
    const e = flag(m.disabled, "disabled");
    if (e) return e;
    for (const k of ["social_security_monthly", "other_unearned_monthly", "medical_monthly", "child_support_paid_monthly"]) {
      const e2 = money(m[k], k);
      if (e2) return e2;
    }
    if (m.earned_income !== undefined) {
      if (!Array.isArray(m.earned_income) || m.earned_income.length > MAX_PAY_LINES) return `earned_income must list at most ${MAX_PAY_LINES} pay lines`;
      for (const p of m.earned_income) {
        if (!isObj(p)) return "each pay line must be an object";
        const e3 = money(p.amount, "pay amount");
        if (e3) return e3;
        if (p.frequency !== null && p.frequency !== undefined && !FREQUENCIES.has(p.frequency as string)) return "pay frequency must be weekly, biweekly, semimonthly or monthly";
      }
    }
  }
  return null;
}

/** The caseworker's budget: only the known line keys, each a finite number. */
export function checkWorker(w: unknown): string | null {
  if (!isObj(w)) return "the caseworker's budget must be an object of line amounts";
  const known = new Set<string>(WORKER_LINES as readonly string[]);
  for (const [k, v] of Object.entries(w)) {
    if (!known.has(k)) return `unknown budget line ${k}`;
    if (v === null || v === undefined) continue;
    if (typeof v !== "number" || !Number.isFinite(v) || Math.abs(v) > MAX_MONEY) return `budget line ${k} must be a number`;
    if (v < 0) return `budget line ${k} can't be negative`;
  }
  if (typeof w.allotment !== "number") return "the caseworker's budget needs its monthly allotment";
  return null;
}

/**
 * Who is calling, for the rate limits. Only Cloudflare's cf-connecting-ip is trusted: Cloudflare sets it
 * on every request through the tunnel and a client can't override it. X-Forwarded-For and X-Real-IP are
 * set by the client, so they're ignored, and every caller without Cloudflare's header shares one limited key.
 */
export function callerKey(req: Request): string {
  return req.headers.get("cf-connecting-ip")?.trim() || "direct";
}

/** A fixed-window counter per caller. Per server instance, so on a host with many instances it is a soft limit. */
export class RateLimiter {
  private hits = new Map<string, { start: number; n: number }>();
  private limit: number;
  private windowMs: number;
  constructor(limit: number, windowMs: number) {
    this.limit = limit;
    this.windowMs = windowMs;
  }
  take(key: string, now = Date.now()): boolean {
    const h = this.hits.get(key);
    if (!h || now - h.start >= this.windowMs) {
      this.hits.set(key, { start: now, n: 1 });
      if (this.hits.size > 10_000) this.hits.clear();
      return true;
    }
    if (h.n >= this.limit) return false;
    h.n += 1;
    return true;
  }
}
