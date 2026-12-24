import { expect, test, type Page } from "@playwright/test";

const NAMES = Array.from({ length: 20 }, (_, index) => `MathsPlayer${String(index + 1).padStart(2, "0")}`);

async function noSidewaysScroll(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(2);
}

test("twenty players finish a quick maths game", async ({ browser }, testInfo) => {
  test.skip(testInfo.project.name !== "chromium-desktop", "The 20-player maths run uses one Chromium desktop project.");
  test.setTimeout(180_000);

  const contexts = await Promise.all(NAMES.map(() => browser.newContext({ viewport: { width: 1280, height: 800 } })));
  const pages = await Promise.all(contexts.map((context) => context.newPage()));
  const host = pages[0]!;

  await host.goto("/");
  await host.getByRole("button", { name: "Create a game" }).click();
  await host.locator("#nickname").fill(NAMES[0]!);
  await host.getByRole("button", { name: "Quick Maths" }).click();
  await host.getByRole("button", { name: "3", exact: true }).click();
  await host.getByRole("button", { name: "Open the room" }).click();
  await expect(host.getByTestId("room-code")).toBeVisible();
  const code = (await host.getByTestId("room-code").innerText()).trim();

  for (let index = 1; index < pages.length; index++) {
    const page = pages[index]!;
    await page.goto("/");
    await page.getByRole("button", { name: "Join with a code" }).click();
    await page.locator("#code").fill(code);
    await page.locator("#nickname").fill(NAMES[index]!);
    await page.getByRole("button", { name: "Join", exact: true }).click();
    await expect(page.getByTestId("room-code")).toHaveText(code);
  }

  await expect(host.locator(".players li")).toHaveCount(20);
  await host.setViewportSize({ width: 360, height: 740 });
  await noSidewaysScroll(host);
  await host.screenshot({ path: "test-results/maths-twenty-lobby-360.png", fullPage: true });
  await host.setViewportSize({ width: 1280, height: 800 });

  await Promise.all(pages.map((page) => page.locator("#ready").evaluate((button) => (button as HTMLButtonElement).click())));
  await expect(host.getByTestId("math-question")).toBeVisible({ timeout: 20_000 });
  await host.setViewportSize({ width: 360, height: 740 });
  await noSidewaysScroll(host);
  await host.screenshot({ path: "test-results/maths-twenty-round-360.png", fullPage: true });
  await host.setViewportSize({ width: 1280, height: 800 });

  const dropped = pages[7]!;
  const droppedContext = contexts[7]!;
  await droppedContext.setOffline(true);
  await dropped.waitForTimeout(600);
  await droppedContext.setOffline(false);
  await dropped.reload();
  await expect(dropped.getByText(NAMES[7]!)).toBeVisible({ timeout: 15_000 });
  await expect(dropped.getByTestId("math-question")).toBeVisible({ timeout: 15_000 });

  for (let round = 0; round < 3; round++) {
    for (const page of pages) {
      await expect(page.locator("#answer")).toBeEnabled({ timeout: 20_000 });
      await page.locator("#answer").fill("0");
      await page.getByRole("button", { name: "Submit" }).click();
    }
    await expect(host.getByTestId("reveal-answer")).toBeVisible({ timeout: 20_000 });
    if (round < 2) {
      await expect(host.getByRole("heading", { name: "Scores" })).toBeVisible({ timeout: 15_000 });
      await expect(host.locator(".board li")).toHaveCount(20);
    }
  }

  await expect(host.getByTestId("finale")).toBeVisible({ timeout: 15_000 });
  await host.getByRole("button", { name: "Skip" }).click();
  await expect(host.getByRole("heading", { name: "Nobody cracked it this time." })).toBeVisible();
  await host.setViewportSize({ width: 360, height: 740 });
  await noSidewaysScroll(host);
  await host.screenshot({ path: "test-results/maths-twenty-podium-360.png", fullPage: true });

  await Promise.all(contexts.map((context) => context.close()));
});
