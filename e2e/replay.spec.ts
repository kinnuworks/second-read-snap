import { expect, test } from "@playwright/test";

// The replay screen: both held-out results with their intervals, then a live replay of
// held-out cases through the real path (model extraction, engine in a sandbox, comparison).
test("replay: recorded results, then 6 live cases", async ({ page }) => {
  await page.goto("/replay");
  const recorded = page.getByTestId("recorded");
  await expect(recorded).toContainText("150 of 150");
  await expect(recorded).toContainText("146 of 150");
  await expect(recorded).toContainText("106 of 150");
  await expect(recorded).toContainText("3 of 50");
  await page.getByTestId("replay-count").selectOption("6");
  await page.getByTestId("replay-run").click();
  await expect(page.getByTestId("replay-done")).toContainText("6 of 6 checked", { timeout: 300_000 });
  await expect(page.getByTestId("replay-rows").locator("tr")).toHaveCount(7);
});
