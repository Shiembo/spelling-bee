import { expect, test, type Page } from "@playwright/test";
import { evaluatePrompt } from "../unit/bodmas-eval";

async function join(page: Page, code: string, name: string): Promise<void> {
  await page.goto("/");
  await page.getByRole("button", { name: "Join with a code" }).click();
  await page.locator("#code").fill(code);
  await page.locator("#nickname").fill(name);
  await page.getByRole("button", { name: "Join", exact: true }).click();
}

test("the TV crowns the winning team even when the top scorer is on the other side", async ({ browser }, testInfo) => {
  test.skip(testInfo.project.name !== "chromium-desktop", "The TV layout run uses one Chromium desktop project.");
  test.setTimeout(150_000);
  const contexts = await Promise.all([0, 1, 2, 3].map(() => browser.newContext({ viewport: { width: 1366, height: 768 } })));
  const [host, ben, cara, tv] = await Promise.all(contexts.map((context) => context.newPage())) as [Page, Page, Page, Page];
  await host.goto("/");
  await host.getByRole("button", { name: "Create a game" }).click();
  await host.locator("#nickname").fill("Ada");
  await host.getByRole("button", { name: "Quick Maths" }).click();
  await host.getByRole("button", { name: "3", exact: true }).click();
  await host.getByRole("button", { name: "Open the room" }).click();
  const code = (await host.getByTestId("room-code").innerText()).trim();
  await join(ben, code, "Ben");
  await join(cara, code, "Cara");
  await tv.goto(`/tv/${code}`);
  await host.getByRole("button", { name: "Teams on" }).click();
  await host.getByRole("button", { name: /Foxes/ }).click();
  await cara.getByRole("button", { name: /Foxes/ }).click();
  await ben.getByRole("button", { name: /Herons/ }).click();
  for (const page of [host, ben, cara]) await page.getByRole("button", { name: /ready/i }).click();
  // Ada is fastest and right, Cara always misses, Ben is right but slower: Ada tops the board, Herons have the better average.
  for (let round = 0; round < 3; round++) {
    for (const page of [host, cara, ben]) {
      await expect(page.locator("#answer")).toBeEnabled({ timeout: 25_000 });
      const answer = evaluatePrompt((await page.getByTestId("math-question").innerText()).trim());
      await page.locator("#answer").fill(String(page === cara ? answer + 1 : answer));
      await page.getByRole("button", { name: "Submit" }).click();
    }
    await expect(tv.locator(".tv-fastest")).toHaveText("Fastest: Ada", { timeout: 20_000 });
    await expect(tv.getByText("Got it: Ada, Ben")).toBeVisible();
    if (round === 0) await tv.screenshot({ path: testInfo.outputPath("reveal.png") });
    await expect(tv.locator(".tv-fastest")).toHaveCount(0, { timeout: 20_000 });
  }
  await expect(tv.getByTestId("tv-team-winner")).toHaveText("Herons win.", { timeout: 30_000 });
  await tv.waitForTimeout(500);
  await tv.screenshot({ path: testInfo.outputPath("team-winner.png") });
  await expect(tv.getByTestId("tv-result")).toHaveText("Herons win.", { timeout: 20_000 });
  await tv.waitForTimeout(300);
  await tv.screenshot({ path: testInfo.outputPath("team-podium.png") });
  await Promise.all(contexts.map((context) => context.close()));
});
