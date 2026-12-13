import { expect, test } from "@playwright/test";

// The demo path a judge takes: open the app, run the second read on the sample case,
// see the overpayment and the first wrong line with its rule, then decide.
test("sample case: catches the left-out second job", async ({ page }) => {
  await page.goto("/?sample=case-3");
  await page.getByTestId("run").click();
  await expect(page.getByTestId("verdict")).toContainText("Overpaid by $200.00 a month", { timeout: 300_000 });
  await expect(page.getByTestId("root")).toContainText("Earned income");
  await expect(page.getByTestId("root")).toContainText("7 CFR");
  await expect(page.getByTestId("sandbox")).toContainText("sandbox");
  await page.getByTestId("send-back").click();
  await expect(page.getByTestId("decision")).toContainText("sent back");
});

test("correct budget: no findings", async ({ page }) => {
  await page.goto("/?sample=case-0");
  await page.getByTestId("run").click();
  await expect(page.getByTestId("verdict")).toContainText("matches the rules", { timeout: 300_000 });
});

test("missing rent: refuses to guess", async ({ page }) => {
  await page.goto("/?sample=missing-rent");
  await page.getByTestId("run").click();
  await expect(page.getByTestId("missing")).toContainText("rent", { timeout: 300_000 });
});

test("cost-share panel: the state's error rate, its FY2028 share and the source", async ({ page }) => {
  await page.goto("/?sample=case-3");
  await page.getByTestId("run").click();
  const panel = page.getByTestId("cost-share");
  await expect(panel).toContainText("Michigan", { timeout: 300_000 });
  await expect(panel).toContainText("9.89%");
  await expect(panel).toContainText("10% of its SNAP benefit costs");
  await expect(panel).toContainText("$300 million");
  await expect(panel).toContainText("$2,400 a year");
  await expect(panel.getByRole("link", { name: /CBPP/ })).toHaveAttribute("href", /cbpp\.org/);
});

test("Spanish note sample: catches the biweekly conversion", async ({ page }) => {
  await page.goto("/?sample=es-tx");
  await page.getByTestId("run").click();
  await expect(page.getByTestId("verdict")).toContainText("Overpaid by $29.00 a month", { timeout: 300_000 });
  await expect(page.getByTestId("root")).toContainText("Earned income");
  await expect(page.getByTestId("root")).toContainText("2.15");
});

// Local mode (the local server sets BOXLITE_ROOTFS): the engine image boots with outbound network off,
// checked from inside the box. check.sh runs against the local server, so this always runs there.
test("local mode: outbound network off, checked", async ({ page }) => {
  await page.goto("/?sample=case-0");
  await page.getByTestId("run").click();
  await expect(page.getByTestId("sandbox")).toContainText("outbound network off", { timeout: 300_000 });
});

test("pay stub sample: net pay used instead of gross", async ({ page }) => {
  await page.goto("/?sample=stub-oh");
  await expect(page.getByTestId("stubs")).toContainText("1 pay stub attached");
  await page.getByTestId("run").click();
  await expect(page.getByTestId("verdict")).toContainText("Overpaid by $55.00 a month", { timeout: 300_000 });
  await expect(page.getByTestId("root")).toContainText("Earned income");
});

// v1 judging: the app screenshot showed only the empty form. The first screen now runs the first sample on arrival
// and states the held-out result with its label.
test("first screen: runs the first sample on arrival and shows the tested result", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("headline")).toContainText("150 of 150");
  await expect(page.getByTestId("headline")).toContainText("not real users");
  await expect(page.getByTestId("verdict")).toContainText("Overpaid by $200.00 a month", { timeout: 300_000 });
});
