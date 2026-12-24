import { expect, test, type Page } from "@playwright/test";
import { evaluatePrompt } from "../unit/bodmas-eval";

async function createGame(page: Page, nickname: string, rounds = 3) {
  await page.goto("/");
  await page.getByRole("button", { name: "Create a game" }).click();
  await page.locator("#nickname").fill(nickname);
  await page.getByRole("button", { name: String(rounds), exact: true }).click();
  await page.getByRole("button", { name: "Open the room" }).click();
  await expect(page.getByTestId("room-code")).toBeVisible();
  return (await page.getByTestId("room-code").innerText()).trim();
}

async function joinGame(page: Page, code: string, nickname: string) {
  await page.goto("/");
  await page.getByRole("button", { name: "Join with a code" }).click();
  await page.locator("#code").fill(code);
  await page.locator("#nickname").fill(nickname);
  await page.getByRole("button", { name: "Join", exact: true }).click();
  await expect(page.getByTestId("room-code")).toHaveText(code);
}

async function answerMaths(page: Page, wrong = false) {
  await expect(page.getByTestId("math-question")).toBeVisible({ timeout: 20_000 });
  await expect(page.locator("#answer")).toBeEnabled({ timeout: 20_000 });
  const prompt = (await page.getByTestId("math-question").innerText()).trim();
  const answer = evaluatePrompt(prompt);
  await page.locator("#answer").fill(String(wrong ? answer + 1 : answer));
  await page.getByRole("button", { name: "Submit" }).click();
}

test("a team maths game shows average standings and crowns the winning team", async ({ browser }) => {
  const hostContext = await browser.newContext();
  const guestContext = await browser.newContext();
  const host = await hostContext.newPage();
  const guest = await guestContext.newPage();
  await host.goto("/");
  await host.getByRole("button", { name: "Create a game" }).click();
  await host.locator("#nickname").fill("Ada");
  await host.getByRole("button", { name: "Quick Maths" }).click();
  await host.getByRole("button", { name: "3", exact: true }).click();
  await host.getByRole("button", { name: "Open the room" }).click();
  const code = (await host.getByTestId("room-code").innerText()).trim();
  await joinGame(guest, code, "Ben");

  await host.getByRole("button", { name: "Teams on" }).click();
  await host.getByRole("button", { name: /Foxes/ }).click();
  await guest.getByRole("button", { name: /Herons/ }).click();
  await expect(host.locator(".players .meta", { hasText: "Foxes" })).toBeVisible();
  await expect(guest.locator(".players .meta", { hasText: "Herons" })).toBeVisible();

  await host.getByRole("button", { name: /ready/i }).click();
  await guest.getByRole("button", { name: /ready/i }).click();

  for (let round = 0; round < 3; round++) {
    await expect(host.getByRole("button", { name: "Use your hint" })).toHaveCount(0);
    await expect(host.getByTestId("hint")).toHaveCount(0);
    await answerMaths(host);
    await answerMaths(guest, true);
    await expect(host.getByTestId("reveal-answer")).toBeVisible({ timeout: 20_000 });
    if (round < 2) {
      await expect(host.getByRole("heading", { name: "Scores" })).toBeVisible({ timeout: 15_000 });
      await expect(host.getByTestId("team-standings")).toContainText("Foxes");
      await expect(host.getByTestId("team-standings")).toContainText("Herons");
    }
  }

  await expect(host.getByTestId("finale")).toBeVisible({ timeout: 15_000 });
  await host.getByRole("button", { name: "Skip" }).click();
  await expect(host.getByRole("heading", { name: "Foxes win." })).toBeVisible();
  await expect(host.getByTestId("team-standings")).toBeVisible();
  await expect(host.locator(".podium")).toContainText("Ada");
  await hostContext.close();
  await guestContext.close();
});

test("switching games keeps teams and gives spelling hints back", async ({ browser }) => {
  const hostContext = await browser.newContext();
  const guestContext = await browser.newContext();
  const host = await hostContext.newPage();
  const guest = await guestContext.newPage();
  const code = await createGame(host, "Ada", 3);
  await joinGame(guest, code, "Ben");

  await host.getByRole("button", { name: "Teams on" }).click();
  await host.getByRole("button", { name: /Foxes/ }).click();
  await guest.getByRole("button", { name: /Herons/ }).click();
  await host.getByRole("button", { name: "Quick Maths" }).click();
  await expect(guest.getByText(/Mix it up/)).toBeVisible();
  await expect(host.locator(".players .meta", { hasText: "Foxes" })).toBeVisible();
  await expect(guest.locator(".players .meta", { hasText: "Herons" })).toBeVisible();
  await expect(host.getByRole("button", { name: "Teams on" })).toHaveAttribute("aria-pressed", "true");

  await host.getByRole("button", { name: /ready/i }).click();
  await guest.getByRole("button", { name: /ready/i }).click();
  for (let round = 0; round < 3; round++) {
    await expect(host.getByRole("button", { name: "Use your hint" })).toHaveCount(0);
    await answerMaths(host);
    await answerMaths(guest, true);
    await expect(host.getByTestId("reveal-answer")).toBeVisible({ timeout: 20_000 });
    if (round < 2) await expect(host.getByRole("heading", { name: "Scores" })).toBeVisible({ timeout: 15_000 });
  }

  await expect(host.getByTestId("finale")).toBeVisible({ timeout: 15_000 });
  await host.getByRole("button", { name: "Skip" }).click();
  await expect(host.getByRole("heading", { name: "Foxes win." })).toBeVisible();
  await host.getByRole("button", { name: "Spelling" }).click();
  await host.getByRole("button", { name: "Play again" }).click();
  await expect(host.getByText("British spelling is used. American spellings count too.")).toBeVisible();
  await expect(host.locator(".players .meta", { hasText: "Foxes" })).toBeVisible();
  await expect(guest.locator(".players .meta", { hasText: "Herons" })).toBeVisible();

  await host.getByRole("button", { name: /ready/i }).click();
  await guest.getByRole("button", { name: /ready/i }).click();
  await expect(host.locator("#answer")).toBeEnabled({ timeout: 20_000 });
  await host.getByRole("button", { name: "Use your hint" }).click();
  await expect(host.getByTestId("hint")).toContainText("Starts with");
  await hostContext.close();
  await guestContext.close();
});
