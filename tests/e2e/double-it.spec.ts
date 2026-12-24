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

test("Double It can be played in the lobby and shows on the reveal", async ({ page }) => {
  await createGame(page, "Ada", 3);
  await expect(page.getByTestId("double-it-card")).toBeVisible();
  await page.getByRole("button", { name: "Play Double It" }).click();
  await expect(page.getByTestId("double-it-on")).toBeVisible();
  await page.getByRole("button", { name: /ready/i }).click();
  await expect(page.locator("#answer")).toBeEnabled({ timeout: 20_000 });
  await expect(page.getByTestId("double-it-on")).toBeVisible();
  await page.locator("#answer").fill("colour");
  await page.getByRole("button", { name: "Submit" }).click();
  await expect(page.getByTestId("reveal-word")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId("double-it-reveal")).toContainText("played Double It and it paid off");
});
