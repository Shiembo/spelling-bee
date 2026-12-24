import { expect, test, type Page } from "@playwright/test";

const NAMES = Array.from({ length: 20 }, (_, index) => `LongnamePlayer${String(index + 1).padStart(2, "0")}`);

async function noSidewaysScroll(page: Page) {
  const overflow = await page.evaluate(() => {
    const width = window.innerWidth;
    const wide = [...document.querySelectorAll("body *")].filter((node) => node.getBoundingClientRect().right > width + 2);
    return {
      extra: document.documentElement.scrollWidth - width,
      wide: wide.slice(0, 6).map((node) => `${node.tagName}.${(node as HTMLElement).className} ${Math.round(node.getBoundingClientRect().right)}`),
    };
  });
  expect(overflow.extra, overflow.wide.join(" | ")).toBeLessThanOrEqual(2);
}

async function checkCrowd(page: Page, label: string, everyName: boolean) {
  for (const size of [{ width: 1280, height: 800 }, { width: 360, height: 740 }]) {
    await page.setViewportSize(size);
    await expect(page.getByText(NAMES[0]!, { exact: false }).first()).toBeVisible();
    if (everyName) await expect(page.getByText(NAMES[19]!, { exact: false }).first()).toBeVisible();
    await noSidewaysScroll(page);
    await page.screenshot({ path: `test-results/twenty-${label}-${size.width}.png`, fullPage: true });
  }
  await page.setViewportSize({ width: 1280, height: 800 });
}

test("twenty players finish a game after one drop and reconnect", async ({ browser }, testInfo) => {
  test.skip(testInfo.project.name !== "chromium-desktop", "The 20-player run uses one Chromium desktop project.");
  test.setTimeout(180_000);

  const contexts = await Promise.all(NAMES.map(() => browser.newContext({ viewport: { width: 1280, height: 800 } })));
  const pages = await Promise.all(contexts.map((context) => context.newPage()));
  const host = pages[0]!;

  await host.goto("/");
  await host.getByRole("button", { name: "Create a game" }).click();
  await host.locator("#nickname").fill(NAMES[0]!);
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
  await checkCrowd(host, "lobby", true);

  await Promise.all(pages.map((page) => page.locator("#ready").evaluate((button) => (button as HTMLButtonElement).click())));
  await expect(host.locator("#answer")).toBeVisible({ timeout: 20_000 });
  await expect(host.getByText(/In:|Nobody has sent/)).toBeVisible();
  await checkCrowd(host, "round", false);

  const dropped = pages[7]!;
  const droppedContext = contexts[7]!;
  await droppedContext.setOffline(true);
  await dropped.waitForTimeout(600);
  await droppedContext.setOffline(false);
  await dropped.reload();
  await expect(dropped.getByText(NAMES[7]!)).toBeVisible({ timeout: 15_000 });
  await expect(dropped.locator("#answer")).toBeVisible({ timeout: 15_000 });

  for (let round = 0; round < 3; round++) {
    for (const page of pages) {
      await expect(page.locator("#answer")).toBeEnabled({ timeout: 20_000 });
      await page.locator("#answer").fill("guess");
      await page.getByRole("button", { name: "Submit" }).click();
    }
    await expect(host.getByTestId("reveal-word")).toBeVisible({ timeout: 20_000 });
    if (round < 2) {
      await expect(host.getByRole("heading", { name: "Scores" })).toBeVisible({ timeout: 15_000 });
      await expect(host.locator(".board li")).toHaveCount(20);
      if (round === 0) await checkCrowd(host, "leaderboard", true);
    }
  }

  await expect(host.getByTestId("finale")).toBeVisible({ timeout: 15_000 });
  await host.getByRole("button", { name: "Skip" }).click();
  await expect(host.getByRole("heading", { name: "Nobody cracked it this time." })).toBeVisible();
  await expect(host.locator(".podium")).toHaveCount(0);
  await checkCrowd(host, "podium", false);

  await Promise.all(contexts.map((context) => context.close()));
});
