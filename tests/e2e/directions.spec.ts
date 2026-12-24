import { expect, test, type Page } from "@playwright/test";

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

test("scores show a countdown and the next round starts", async ({ page }) => {
  await createGame(page, "Ada", 3);
  await page.getByRole("button", { name: /ready/i }).click();
  await expect(page.locator("#answer")).toBeEnabled({ timeout: 20_000 });
  await page.locator("#answer").fill("guess");
  await page.getByRole("button", { name: "Submit" }).click();
  await expect(page.getByTestId("reveal-word")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole("heading", { name: "Scores" })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId("scores-countdown")).toBeVisible();
  await expect(page.getByTestId("scores-countdown")).toContainText(/Next word in [1-9]/);
  await expect(page.getByTestId("round-progress")).toContainText("Round 2 of 3");
  await expect(page.locator("#answer")).toBeEnabled({ timeout: 15_000 });
  await expect(page.getByTestId("seconds-left")).toBeVisible();
});

test("a submitted player sees who is still answering", async ({ browser }) => {
  const hostContext = await browser.newContext();
  const guestContext = await browser.newContext();
  const host = await hostContext.newPage();
  const guest = await guestContext.newPage();
  const code = await createGame(host, "Ada", 3);
  await joinGame(guest, code, "Ben");
  await host.getByRole("button", { name: /ready/i }).click();
  await guest.getByRole("button", { name: /ready/i }).click();
  await expect(host.locator("#answer")).toBeEnabled({ timeout: 20_000 });
  await host.locator("#answer").fill("guess");
  await host.getByRole("button", { name: "Submit" }).click();
  await expect(host.getByRole("button", { name: "Sent", exact: true })).toBeVisible();
  await expect(host.getByLabel("Ada, answered")).toBeVisible();
  await expect(host.getByLabel("Ben, still answering")).toBeVisible();
  await hostContext.close();
  await guestContext.close();
});

test("a guest on the podium sees who they are waiting for", async ({ browser }) => {
  const hostContext = await browser.newContext();
  const guestContext = await browser.newContext();
  const host = await hostContext.newPage();
  const guest = await guestContext.newPage();
  const code = await createGame(host, "Ada", 3);
  await joinGame(guest, code, "Ben");
  await host.getByRole("button", { name: /ready/i }).click();
  await guest.getByRole("button", { name: /ready/i }).click();
  for (let round = 0; round < 3; round++) {
    await expect(host.locator("#answer")).toBeEnabled({ timeout: 20_000 });
    await host.locator("#answer").fill("guess");
    await host.getByRole("button", { name: "Submit" }).click();
    await guest.locator("#answer").fill("guess");
    await guest.getByRole("button", { name: "Submit" }).click();
    await expect(host.getByTestId("reveal-word")).toBeVisible({ timeout: 20_000 });
    if (round < 2) await expect(host.getByRole("heading", { name: "Scores" })).toBeVisible({ timeout: 15_000 });
  }
  await expect(host.getByTestId("finale")).toBeVisible({ timeout: 15_000 });
  await host.getByRole("button", { name: "Skip" }).click();
  await expect(guest.getByTestId("waiting-host")).toHaveText("Waiting for Ada to start another game.");
  await hostContext.close();
  await guestContext.close();
});
