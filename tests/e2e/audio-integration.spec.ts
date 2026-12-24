import { expect, test, type Page } from "@playwright/test";

async function createSpelling(page: Page, nickname: string) {
  await page.goto("/");
  await page.getByRole("button", { name: "Create a game" }).click();
  await page.locator("#nickname").fill(nickname);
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

test("hear listeners leave the hint button and reactions working", async ({ browser }) => {
  const hostContext = await browser.newContext();
  const guestContext = await browser.newContext();
  const host = await hostContext.newPage();
  const guest = await guestContext.newPage();
  const code = await createSpelling(host, "Ada");
  await joinGame(guest, code, "Ben");
  await guest.getByRole("button", { name: "React 👏" }).click();
  await expect(host.getByText("Ben: 👏")).toBeVisible();

  await host.getByRole("button", { name: /ready/i }).click();
  await guest.getByRole("button", { name: /ready/i }).click();
  await expect(host.locator("#answer")).toBeEnabled({ timeout: 20_000 });
  await host.getByRole("button", { name: "Use your hint" }).click();
  await expect(host.getByTestId("hint")).toContainText("Starts with");
  await expect(guest.getByTestId("hint")).toHaveCount(0);

  await hostContext.close();
  await guestContext.close();
});

test("Quick Maths keeps the number pad and does not play a spoken word", async ({ page }) => {
  const audioRequests: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/audio/")) audioRequests.push(request.url());
  });

  await page.goto("/");
  await page.getByRole("button", { name: "Create a game" }).click();
  await page.locator("#nickname").fill("Ada");
  await page.getByRole("button", { name: "Quick Maths" }).click();
  await page.getByRole("button", { name: "3", exact: true }).click();
  await page.getByRole("button", { name: "Open the room" }).click();
  await expect(page.getByTestId("room-code")).toBeVisible();
  await expect(page.getByRole("button", { name: "Test sound" })).toBeVisible();

  await page.getByRole("button", { name: /ready/i }).click();
  await expect(page.getByTestId("math-question")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole("button", { name: "Replay word" })).toHaveCount(0);
  await page.getByTestId("math-pad").getByRole("button", { name: "1" }).click();
  await page.getByTestId("math-pad").getByRole("button", { name: "2" }).click();
  await expect(page.locator("#answer")).toHaveValue("12");
  await page.getByTestId("math-pad").getByRole("button", { name: "Clear" }).click();
  await expect(page.locator("#answer")).toHaveValue("");

  const speech = await page.evaluate(() => {
    const el = document.querySelector("#hearthbee-speech");
    if (!(el instanceof HTMLAudioElement)) return { present: false, paused: true, src: "" };
    return { present: true, paused: el.paused, src: el.currentSrc || el.src };
  });
  expect(speech.paused).toBeTruthy();
  expect(speech.src).not.toMatch(/\/audio\/[a-f0-9]+\.mp3/);
  expect(audioRequests).toEqual([]);
});
