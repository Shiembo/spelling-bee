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

test("winner screen shows earned awards and never a blank answer", async ({ browser }) => {
  const hostContext = await browser.newContext();
  const guestContext = await browser.newContext();
  const host = await hostContext.newPage();
  const guest = await guestContext.newPage();
  const code = await createGame(host, "Ada", 3);
  await joinGame(guest, code, "Ben");
  await host.getByRole("button", { name: "Play Double It" }).click();
  await host.getByRole("button", { name: /ready/i }).click();
  await guest.getByRole("button", { name: /ready/i }).click();

  for (let round = 0; round < 3; round++) {
    await expect(host.locator("#answer")).toBeEnabled({ timeout: 20_000 });
    await host.locator("#answer").fill("colour");
    await host.getByRole("button", { name: "Submit" }).click();
    await expect(guest.locator("#answer")).toBeEnabled({ timeout: 20_000 });
    await guest.locator("#answer").fill("zzzzzz");
    await guest.getByRole("button", { name: "Submit" }).click();
    await expect(host.getByTestId("reveal-word")).toBeVisible({ timeout: 20_000 });
    if (round < 2) await expect(host.getByRole("heading", { name: "Scores" })).toBeVisible({ timeout: 15_000 });
  }

  await expect(host.getByTestId("finale")).toBeVisible({ timeout: 15_000 });
  await host.getByRole("button", { name: "Skip" }).click();
  await expect(host.getByRole("heading", { name: "Awards" })).toBeVisible();
  await expect(host.getByTestId("award").first()).toBeVisible();
  await expect(host.getByText("Fastest fingers")).toBeVisible();
  await expect(host.getByText("Most creative answer")).toBeVisible();
  await expect(host.getByText(/Typed/)).toBeVisible();
  await expect(host.locator("[data-testid=award]")).toHaveCount(await host.locator("[data-testid=award]").count());
  const details = await host.locator("[data-testid=award]").allInnerTexts();
  expect(details.every((text) => text.trim().length > 0 && !text.includes("Typed “”"))).toBe(true);

  await hostContext.close();
  await guestContext.close();
});
