import { expect, test, type Page } from "@playwright/test";
import { evaluatePrompt } from "../unit/bodmas-eval";

async function createMaths(page: Page, nickname: string, rounds = 3) {
  await page.goto("/");
  await page.getByRole("button", { name: "Create a game" }).click();
  await page.locator("#nickname").fill(nickname);
  await page.getByRole("button", { name: "Quick Maths" }).click();
  await page.getByRole("button", { name: String(rounds), exact: true }).click();
  await page.getByRole("button", { name: "Open the room" }).click();
  await expect(page.getByTestId("room-code")).toBeVisible();
  await expect(page.getByText("British spelling is used. American spellings count too.")).toHaveCount(0);
  await expect(page.getByText("Room options")).toHaveCount(0);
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

async function answerCurrent(page: Page, value?: string) {
  await expect(page.getByTestId("math-question")).toBeVisible({ timeout: 20_000 });
  await expect(page.locator("#answer")).toBeEnabled({ timeout: 20_000 });
  const prompt = (await page.getByTestId("math-question").innerText()).trim();
  const answer = value ?? String(evaluatePrompt(prompt));
  await page.locator("#answer").fill(answer);
  await page.getByRole("button", { name: "Submit" }).click();
}

test("quick maths shows one question, hides the answer, and names the fastest player", async ({ browser }) => {
  const payloads: string[] = [];
  const hostContext = await browser.newContext();
  const guestContext = await browser.newContext();
  const host = await hostContext.newPage();
  const guest = await guestContext.newPage();
  host.on("websocket", (socket) => {
    socket.on("framereceived", (frame) => payloads.push(String(frame.payload)));
  });

  const code = await createMaths(host, "Ada", 3);
  await joinGame(guest, code, "Ben");
  await host.getByRole("button", { name: /ready/i }).click();
  await guest.getByRole("button", { name: /ready/i }).click();

  await expect(host.getByTestId("math-question")).toBeVisible({ timeout: 15_000 });
  await expect(guest.getByTestId("math-question")).toHaveText(await host.getByTestId("math-question").innerText());
  await expect(host.getByTestId("math-pad")).toBeVisible();
  await expect(host.locator("#answer")).toHaveAttribute("inputmode", "numeric");

  const before = payloads.join("\n");
  expect(before).toMatch(/"prompt"\s*:/);
  expect(before).not.toMatch(/"answer"\s*:/);
  expect(before).not.toMatch(/"working"\s*:/);
  expect(before).not.toMatch(/"word"\s*:\s*"[^"]+"/);

  await answerCurrent(host);
  await guest.waitForTimeout(400);
  await answerCurrent(guest);
  await expect(host.getByTestId("reveal-answer")).toBeVisible({ timeout: 15_000 });
  await expect(host.getByTestId("math-working")).toBeVisible();
  await expect(host.getByTestId("math-first")).toContainText(/First: Ada,/);
  await expect(host.getByTestId("math-first")).toContainText(/seconds/);

  for (let round = 1; round < 3; round++) {
    await expect(host.getByRole("heading", { name: "Scores" })).toBeVisible({ timeout: 15_000 });
    await answerCurrent(host);
    await answerCurrent(guest);
    await expect(host.getByTestId("reveal-answer")).toBeVisible({ timeout: 15_000 });
  }

  await expect(host.getByTestId("finale")).toBeVisible({ timeout: 15_000 });
  await host.getByRole("button", { name: "Skip" }).click();
  await expect(host.getByText("Fastest fingers")).toBeVisible();
  await hostContext.close();
  await guestContext.close();
});

test("the host can switch spelling and maths in the same room", async ({ browser }) => {
  const hostContext = await browser.newContext();
  const guestContext = await browser.newContext();
  const host = await hostContext.newPage();
  const guest = await guestContext.newPage();
  await host.goto("/");
  await host.getByRole("button", { name: "Create a game" }).click();
  await host.locator("#nickname").fill("Hosta");
  await host.getByRole("button", { name: "3", exact: true }).click();
  await host.getByRole("button", { name: "Open the room" }).click();
  const code = (await host.getByTestId("room-code").innerText()).trim();
  await joinGame(guest, code, "Guesta");
  await expect(host.getByText("British spelling is used. American spellings count too.")).toBeVisible();

  await host.getByRole("button", { name: "Quick Maths" }).click();
  await expect(guest.getByText(/Mix it up/)).toBeVisible();
  await expect(guest.getByText("British spelling is used. American spellings count too.")).toHaveCount(0);
  await host.getByRole("button", { name: /ready/i }).click();
  await guest.getByRole("button", { name: /ready/i }).click();
  await answerCurrent(host, "0");
  await answerCurrent(guest, "0");
  await expect(host.getByTestId("reveal-answer")).toBeVisible({ timeout: 15_000 });
  await expect(host.getByRole("heading", { name: "Scores" })).toBeVisible({ timeout: 15_000 });
  await answerCurrent(host, "0");
  await answerCurrent(guest, "0");
  await expect(host.getByRole("heading", { name: "Scores" })).toBeVisible({ timeout: 15_000 });
  await expect(host.getByTestId("double-soon")).toBeVisible();
  await answerCurrent(host, "0");
  await answerCurrent(guest, "0");
  await expect(host.getByTestId("finale")).toBeVisible({ timeout: 15_000 });
  await host.getByRole("button", { name: "Skip" }).click();
  await host.getByRole("button", { name: "Spelling" }).click();
  await host.getByRole("button", { name: "Play again" }).click();
  await expect(host.getByTestId("room-code")).toHaveText(code);
  await expect(host.getByText("Guesta")).toBeVisible();
  await expect(host.getByText("British spelling is used. American spellings count too.")).toBeVisible();
  await hostContext.close();
  await guestContext.close();
});

test("maths still works with effects muted and after a refresh", async ({ page }) => {
  await createMaths(page, "Solo", 3);
  await page.getByRole("button", { name: "Mute effects" }).click();
  await page.getByRole("button", { name: /ready/i }).click();
  await expect(page.getByTestId("math-question")).toBeVisible({ timeout: 15_000 });
  await page.reload();
  await expect(page.getByText("Solo")).toBeVisible({ timeout: 10_000 });
  await expect(page.getByTestId("math-question")).toBeVisible({ timeout: 15_000 });
  await page.getByTestId("math-pad").getByRole("button", { name: "1" }).click();
  await page.getByTestId("math-pad").getByRole("button", { name: "Enter" }).click();
  await expect(page.getByTestId("reveal-answer")).toBeVisible({ timeout: 15_000 });
});
