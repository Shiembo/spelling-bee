import { expect, test, type Browser, type Page } from "@playwright/test";

async function createRoom(page: Page, game: "spelling" | "maths" | "knowledge", nickname: string) {
  await page.goto("/");
  await page.getByRole("button", { name: "Create a game" }).click();
  await page.locator("#nickname").fill(nickname);
  if (game === "maths") await page.getByRole("button", { name: "Quick Maths" }).click();
  if (game === "knowledge") {
    await page.getByRole("button", { name: "General Knowledge" }).click();
    await expect(page.getByRole("button", { name: "Mix it up" })).toBeVisible();
  }
  await page.getByRole("button", { name: "3", exact: true }).click();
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

async function openControls(page: Page) {
  await page.getByRole("button", { name: "Host controls" }).click();
  await expect(page.getByTestId("host-panel")).toBeVisible();
}

for (const game of ["spelling", "maths", "knowledge"] as const) {
  test(`${game} host can pause, remove a player, and restart`, async ({ browser }) => {
    const hostContext = await browser.newContext();
    const guestContext = await browser.newContext();
    const host = await hostContext.newPage();
    const guest = await guestContext.newPage();
    const code = await createRoom(host, game, "Ada");
    await joinGame(guest, code, "Ben");
    await host.locator("#ready").click();
    await guest.locator("#ready").click();
    await expect(guest.locator("#answer")).toBeVisible({ timeout: 20_000 });
    await guest.locator("#answer").fill(game === "maths" ? "1" : "guess");

    await openControls(host);
    await host.getByRole("button", { name: "Pause" }).click();
    await expect(guest.getByTestId("paused-banner")).toHaveText("Paused by Ada");
    await expect(guest.locator("#answer")).toHaveValue(game === "maths" ? "1" : "guess");
    await host.getByRole("button", { name: "Resume" }).click();
    await expect(guest.getByTestId("paused-banner")).toHaveCount(0);

    await openControls(host);
    await host.getByRole("button", { name: "Ben" }).click();
    await host.getByRole("button", { name: "Yes, remove" }).click();
    await expect(guest.getByText("The host removed you from the room.")).toBeVisible({ timeout: 10_000 });
    await expect(guest.getByRole("button", { name: "Create a game" })).toBeVisible();

    await openControls(host);
    await host.getByRole("button", { name: "Restart into the lobby" }).click();
    await host.getByRole("button", { name: "Yes, restart into the lobby" }).click();
    await expect(host.getByTestId("room-code")).toHaveText(code);
    await expect(host.getByRole("button", { name: /ready/i })).toBeVisible();
    await hostContext.close();
    await guestContext.close();
  });
}

test("host controls work with teams and the TV can pause", async ({ browser }) => {
  const hostContext = await browser.newContext();
  const guestContext = await browser.newContext();
  const tvContext = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const host = await hostContext.newPage();
  const guest = await guestContext.newPage();
  const tv = await tvContext.newPage();
  const code = await createRoom(host, "spelling", "Ada");
  await joinGame(guest, code, "Ben");
  await host.getByRole("button", { name: "Teams on" }).click();
  await tv.goto(`/tv/${code}`);
  await expect(tv.getByTestId("tv-room-code")).toHaveText(code);
  await host.locator("#ready").click();
  await guest.locator("#ready").click();
  await expect(host.locator("#answer")).toBeVisible({ timeout: 20_000 });
  await openControls(host);
  await host.getByRole("button", { name: "Pause" }).click();
  await expect(tv.getByTestId("tv-paused")).toHaveText("Paused by Ada");
  await host.getByRole("button", { name: "Resume" }).click();
  await expect(tv.getByTestId("tv-paused")).toHaveCount(0);
  await hostContext.close();
  await guestContext.close();
  await tvContext.close();
});

test("end game for everyone closes the room", async ({ browser }) => {
  const hostContext = await browser.newContext();
  const guestContext = await browser.newContext();
  const tvContext = await browser.newContext();
  const host = await hostContext.newPage();
  const guest = await guestContext.newPage();
  const tv = await tvContext.newPage();
  const code = await createRoom(host, "spelling", "Ada");
  await joinGame(guest, code, "Ben");
  await tv.goto(`/tv/${code}`);
  await expect(tv.getByTestId("tv-room-code")).toHaveText(code);
  await openControls(host);
  await host.getByRole("button", { name: "End game for everyone" }).click();
  await host.getByRole("button", { name: "Yes, end the game" }).click();
  await expect(guest.getByText("The host ended the game")).toBeVisible({ timeout: 10_000 });
  await expect(guest.getByRole("button", { name: "Create a game" })).toBeVisible();
  await expect(host.getByRole("button", { name: "Create a game" })).toBeVisible();
  await expect(tv.getByRole("heading", { name: "Show a room" })).toBeVisible({ timeout: 10_000 });
  await expect(tv.getByText("The host ended the game")).toBeVisible();
  await guest.goto(`/j/${code}`);
  await expect(guest.getByRole("button", { name: "Join", exact: true })).toBeVisible();
  await hostContext.close();
  await guestContext.close();
  await tvContext.close();
});
