import { expect, test, type Page } from "@playwright/test";

async function buttonContrastFailures(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const parse = (value: string): [number, number, number, number] | null => {
      const match = value.match(/rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?\)/);
      if (!match) return null;
      return [Number(match[1]), Number(match[2]), Number(match[3]), match[4] == null ? 1 : Number(match[4])];
    };
    const lin = (channel: number) => {
      const c = channel / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    };
    const lum = ([r, g, b]: [number, number, number, number]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
    const contrast = (fg: [number, number, number, number], bg: [number, number, number, number]) => {
      const lighter = Math.max(lum(fg), lum(bg));
      const darker = Math.min(lum(fg), lum(bg));
      return (lighter + 0.05) / (darker + 0.05);
    };
    const backgroundOf = (start: Element): [number, number, number, number] => {
      let node: Element | null = start;
      while (node) {
        const parsed = parse(getComputedStyle(node).backgroundColor);
        if (parsed && parsed[3] > 0.9) return parsed;
        node = node.parentElement;
      }
      return [20, 96, 108, 1];
    };

    const failures: string[] = [];
    for (const button of document.querySelectorAll("button")) {
      const style = getComputedStyle(button);
      const rect = button.getBoundingClientRect();
      if (style.display === "none" || style.visibility === "hidden" || rect.width < 1 || rect.height < 1) continue;
      const text = (button.innerText || "").replace(/\s+/g, " ").trim();
      if (!text) continue;
      const fg = parse(style.color);
      if (!fg) {
        failures.push(`${text}: unreadable colour ${style.color}`);
        continue;
      }
      const ratio = contrast(fg, backgroundOf(button));
      if (ratio < 4.5) failures.push(`${text}: ${ratio.toFixed(2)}:1`);
    }
    return failures;
  });
}

async function expectReadableButtons(page: Page, screen: string) {
  const failures = await buttonContrastFailures(page);
  expect(failures, `${screen}: ${failures.join("; ")}`).toEqual([]);
}

test("visible buttons keep readable contrast on every screen", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "webkit-mobile", "Safari button contrast is checked on WebKit.");
  test.setTimeout(120_000);

  await page.goto("/");
  await expectReadableButtons(page, "home");

  await page.getByRole("button", { name: "Create a game" }).click();
  await expectReadableButtons(page, "create");
  await page.getByRole("button", { name: "Quick Maths" }).click();
  await expectReadableButtons(page, "create maths");
  await page.getByRole("button", { name: "Spelling" }).click();

  await page.goto("/");
  await page.getByRole("button", { name: "Join with a code" }).click();
  await expectReadableButtons(page, "join");

  await page.goto("/");
  await page.getByRole("button", { name: "Create a game" }).click();
  await page.locator("#nickname").fill("Ada");
  await page.getByRole("button", { name: "3", exact: true }).click();
  await page.getByRole("button", { name: "Open the room" }).click();
  await expect(page.getByTestId("room-code")).toBeVisible();
  await expectReadableButtons(page, "lobby teams off");

  await page.getByRole("button", { name: "Teams on" }).click();
  await expect(page.getByRole("button", { name: /Foxes/ })).toBeVisible();
  await expectReadableButtons(page, "lobby teams on");
  await page.locator("summary", { hasText: "Room options" }).click();
  await expectReadableButtons(page, "lobby options");

  await page.locator("#ready").click({ force: true });
  await expect(page.locator("#answer")).toBeEnabled({ timeout: 20_000 });
  await expectReadableButtons(page, "round");
  await page.locator("#answer").fill("guess");
  await page.getByRole("button", { name: "Submit" }).click();
  await expect(page.getByTestId("reveal-word")).toBeVisible({ timeout: 20_000 });
  await expectReadableButtons(page, "reveal");
  await expect(page.getByRole("heading", { name: "Scores" })).toBeVisible({ timeout: 15_000 });
  await expectReadableButtons(page, "scores");

  for (let round = 0; round < 2; round++) {
    await expect(page.locator("#answer")).toBeEnabled({ timeout: 20_000 });
    await page.locator("#answer").fill("guess");
    await page.getByRole("button", { name: "Submit" }).click();
    await expect(page.getByTestId("reveal-word")).toBeVisible({ timeout: 20_000 });
    if (round === 0) await expect(page.getByRole("heading", { name: "Scores" })).toBeVisible({ timeout: 15_000 });
  }
  await expect(page.getByTestId("finale")).toBeVisible({ timeout: 15_000 });
  await expectReadableButtons(page, "finale");
  await page.getByRole("button", { name: "Skip" }).click();
  await expect(page.getByRole("heading", { name: "Nobody cracked it this time." })).toBeVisible();
  await expectReadableButtons(page, "winner");
});
