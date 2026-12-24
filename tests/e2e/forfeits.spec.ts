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

test("last place gets a shared forfeit that can be swapped", async ({ browser }) => {
  const hostContext = await browser.newContext();
  const guestContext = await browser.newContext();
  const host = await hostContext.newPage();
  const guest = await guestContext.newPage();
  const code = await createGame(host, "Ada", 3);
  await expect(host.getByTestId("forfeit-setting")).toBeVisible();
  await joinGame(guest, code, "Ben");
  await host.getByRole("button", { name: /ready/i }).click();
  await guest.getByRole("button", { name: /ready/i }).click();

  for (let round = 0; round < 3; round++) {
    await expect(host.locator("#answer")).toBeEnabled({ timeout: 20_000 });
    await host.locator("#answer").fill("colour");
    await host.getByRole("button", { name: "Submit" }).click();
    await expect(guest.locator("#answer")).toBeEnabled({ timeout: 20_000 });
    await guest.locator("#answer").fill("guess");
    await guest.getByRole("button", { name: "Submit" }).click();
    await expect(host.getByTestId("reveal-word")).toBeVisible({ timeout: 20_000 });
    if (round < 2) await expect(host.getByRole("heading", { name: "Scores" })).toBeVisible({ timeout: 15_000 });
  }

  await expect(host.getByTestId("finale")).toBeVisible({ timeout: 15_000 });
  await host.getByRole("button", { name: "Skip" }).click();
  await expect(host.getByTestId("forfeit-card")).toBeVisible();
  await expect(guest.getByTestId("forfeit-card")).toBeVisible();
  const hostDare = (await host.getByTestId("forfeit-text").innerText()).trim();
  const guestDare = (await guest.getByTestId("forfeit-text").innerText()).trim();
  expect(hostDare).toBe(guestDare);
  expect(hostDare.length).toBeGreaterThan(8);
  await expect(host.getByTestId("forfeit-card")).toContainText("Ben, you came last");
  await guest.getByRole("button", { name: "Give me another" }).click();
  await expect(guest.getByTestId("forfeit-text")).not.toHaveText(guestDare);
  const swapped = (await guest.getByTestId("forfeit-text").innerText()).trim();
  await expect(host.getByTestId("forfeit-text")).toHaveText(swapped);

  await hostContext.close();
  await guestContext.close();
});

test("the host can turn forfeits off in the lobby", async ({ page }) => {
  await createGame(page, "Ada", 3);
  await page.getByRole("button", { name: "Forfeits off" }).click();
  await expect(page.getByRole("button", { name: "Forfeits off" })).toHaveAttribute("aria-pressed", "true");
});
