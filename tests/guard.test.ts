import { test } from "node:test";
import assert from "node:assert/strict";
import { callerKey, checkHousehold, checkWorker, RateLimiter } from "../src/lib/guard.ts";

const ok = {
  state: "OH",
  month: "2026-12",
  rent_monthly: 820,
  heating_cooling: true,
  members: [
    { id: "Dana", age: 41, earned_income: [{ amount: 877.3, frequency: "biweekly" }] },
    { id: "José_1", age: 9 },
  ],
};

test("a normal household passes", () => {
  assert.equal(checkHousehold(ok), null);
});

test("null facts pass: the engine asks for them instead of guessing", () => {
  assert.equal(checkHousehold({ ...ok, rent_monthly: null, state: null, members: [{ id: "A", age: null }] }), null);
});

test("too many members is refused", () => {
  const members = Array.from({ length: 13 }, (_, i) => ({ id: `m${i}`, age: 30 }));
  assert.match(checkHousehold({ ...ok, members }) ?? "", /members/);
});

test("odd values are refused", () => {
  assert.match(checkHousehold({ ...ok, state: "Ohio; rm -rf" }) ?? "", /state/);
  assert.match(checkHousehold({ ...ok, month: "December" }) ?? "", /month/);
  assert.match(checkHousehold({ ...ok, rent_monthly: 1e12 }) ?? "", /rent_monthly/);
  assert.match(checkHousehold({ ...ok, members: [{ id: "x".repeat(100), age: 3 }] }) ?? "", /id/);
  assert.match(checkHousehold({ ...ok, members: [{ id: "A", age: 400 }] }) ?? "", /age/);
  assert.match(
    checkHousehold({ ...ok, members: [{ id: "A", age: 30, earned_income: Array.from({ length: 9 }, () => ({ amount: 1, frequency: "weekly" })) }] }) ?? "",
    /earned_income/,
  );
  assert.match(checkHousehold({ ...ok, members: [{ id: "A", age: 30, earned_income: [{ amount: 1, frequency: "daily" }] }] }) ?? "", /frequency/);
});

test("the worker's budget takes only known lines with finite numbers", () => {
  assert.equal(checkWorker({ earned_income: 898.29, allotment: 808 }), null);
  assert.match(checkWorker({ earned_income: "898" }) ?? "", /earned_income/);
  assert.match(checkWorker({ something_else: 1 }) ?? "", /something_else/);
  assert.match(checkWorker({ allotment: Infinity }) ?? "", /allotment/);
  assert.match(checkWorker(null) ?? "", /budget/);
});

test("the rate limiter allows a burst up to the limit, then refuses until the window passes", () => {
  const rl = new RateLimiter(3, 60_000);
  assert.equal(rl.take("1.2.3.4", 0), true);
  assert.equal(rl.take("1.2.3.4", 1), true);
  assert.equal(rl.take("1.2.3.4", 2), true);
  assert.equal(rl.take("1.2.3.4", 3), false);
  assert.equal(rl.take("5.6.7.8", 3), true);
  assert.equal(rl.take("1.2.3.4", 60_001), true);
});

test("a budget with no allotment is refused: there is nothing to compare", () => {
  assert.match(checkWorker({}) ?? "", /allotment/);
  assert.match(checkWorker({ earned_income: 900 }) ?? "", /allotment/);
});

test("a negative budget line is refused", () => {
  assert.match(checkWorker({ allotment: -5 }) ?? "", /negative/);
  assert.match(checkWorker({ allotment: 400, earned_income: -1 }) ?? "", /negative/);
  assert.equal(checkWorker({ allotment: 400, earned_income: 0 }), null);
});

test("the caller key trusts only Cloudflare's address; forwarded headers can't mint new keys", () => {
  const req = (h: Record<string, string>) => new Request("http://x/api/check", { headers: h });
  assert.equal(callerKey(req({ "cf-connecting-ip": "203.0.113.7", "x-forwarded-for": "1.2.3.4" })), "203.0.113.7");
  assert.equal(callerKey(req({ "x-forwarded-for": "1.2.3.4" })), callerKey(req({ "x-forwarded-for": "5.6.7.8" })));
  assert.equal(callerKey(req({ "x-real-ip": "9.9.9.9" })), callerKey(req({})));
  assert.notEqual(callerKey(req({})), "local");
});
