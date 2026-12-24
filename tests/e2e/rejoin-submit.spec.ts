import { expect, test, type Browser, type Page } from "@playwright/test";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { evaluatePrompt } from "../unit/bodmas-eval";

const answers = new Map<string, string>();
for (const file of readdirSync(join(process.cwd(), "data", "knowledge"))) {
  const questions = JSON.parse(readFileSync(join(process.cwd(), "data", "knowledge", file), "utf8")) as { question: string; answer: string }[];
  for (const question of questions) answers.set(question.question, question.answer);
}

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

async function answerText(page: Page, game: "spelling" | "maths" | "knowledge") {
  if (game === "spelling") return "guess";
  if (game === "maths") {
    await expect(page.getByTestId("math-question")).toBeVisible({ timeout: 20_000 });
    return String(evaluatePrompt((await page.getByTestId("math-question").innerText()).trim()));
  }
  await expect(page.getByTestId("knowledge-question")).toBeVisible({ timeout: 20_000 });
  const prompt = (await page.getByTestId("knowledge-question").innerText()).trim();
  const answer = answers.get(prompt);
  expect(answer, prompt).toBeTruthy();
  return answer!;
}

async function startPair(browser: Browser, game: "spelling" | "maths" | "knowledge") {
  const hostContext = await browser.newContext();
  const guestContext = await browser.newContext();
  const host = await hostContext.newPage();
  const guest = await guestContext.newPage();
  const code = await createRoom(host, game, "Ada");
  await joinGame(guest, code, "Ben");
  await host.getByRole("button", { name: /ready/i }).click();
  await guest.getByRole("button", { name: /ready/i }).click();
  await expect(guest.locator("#answer")).toBeEnabled({ timeout: 20_000 });
  return { hostContext, guestContext, host, guest };
}

async function holdJoin(page: Page) {
  await page.evaluate(() => {
    const api = (window as unknown as { __whizzlebee: { holdRejoin: (hold: boolean) => void; closeSocket: () => void } }).__whizzlebee;
    api.holdRejoin(true);
    api.closeSocket();
  });
  await expect.poll(async () => page.evaluate(() => (window as unknown as { __whizzlebee: { seatReady: () => boolean } }).__whizzlebee.seatReady())).toBe(false);
  await page.waitForTimeout(900);
}

for (const game of ["spelling", "maths", "knowledge"] as const) {
  test(`${game} keeps a submit made while the socket is closed`, async ({ browser }) => {
    const { hostContext, guestContext, host, guest } = await startPair(browser, game);
    const text = await answerText(guest, game);
    await guest.locator("#answer").fill(text);
    await guest.evaluate(() => (window as unknown as { __whizzlebee: { closeSocket: () => void } }).__whizzlebee.closeSocket());
    await expect.poll(async () => guest.evaluate(() => (window as unknown as { __whizzlebee: { seatReady: () => boolean } }).__whizzlebee.seatReady())).toBe(false);
    await guest.getByRole("button", { name: "Submit" }).click();
    await expect(guest.locator("#answer")).toHaveValue(text);
    await expect(guest.getByRole("button", { name: "Sending…" })).toBeVisible();
    await expect(host.locator("body")).not.toContainText(/In:.*Ben/);
    await expect(guest.getByRole("button", { name: "Sent", exact: true })).toBeVisible({ timeout: 15_000 });
    await expect(host.locator("body")).toContainText(/In:.*Ben/, { timeout: 15_000 });
    await hostContext.close();
    await guestContext.close();
  });

  test(`${game} keeps a submit made after reconnect and before rejoin`, async ({ browser }) => {
    const { hostContext, guestContext, host, guest } = await startPair(browser, game);
    const text = await answerText(guest, game);
    await holdJoin(guest);
    await guest.locator("#answer").fill(text);
    await guest.getByRole("button", { name: "Submit" }).click();
    await expect(guest.getByRole("button", { name: "Sending…" })).toBeVisible();
    await expect(host.locator("body")).not.toContainText(/In:.*Ben/);
    await guest.evaluate(() => (window as unknown as { __whizzlebee: { holdRejoin: (hold: boolean) => void } }).__whizzlebee.holdRejoin(false));
    await expect(guest.getByRole("button", { name: "Sent", exact: true })).toBeVisible({ timeout: 15_000 });
    await expect(host.locator("body")).toContainText(/In:.*Ben/, { timeout: 15_000 });
    await hostContext.close();
    await guestContext.close();
  });
}

test("knowledge reveal keeps the typed answer apart from the points", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  const code = await createRoom(page, "knowledge", "Sam");
  await page.getByRole("button", { name: /ready/i }).click();
  await expect(page.getByTestId("knowledge-question")).toBeVisible({ timeout: 20_000 });
  await page.locator("#answer").fill("Test");
  await page.getByRole("button", { name: "Submit" }).click();
  const row = page.locator(".players li").filter({ hasText: "Sam" });
  await expect(row).toBeVisible({ timeout: 15_000 });
  const gap = await row.evaluate((node) => {
    const spans = [...node.querySelectorAll("span")];
    const attempt = spans[0]!.getBoundingClientRect();
    const points = spans[1]!.getBoundingClientRect();
    return points.left - attempt.right;
  });
  expect(gap).toBeGreaterThanOrEqual(8);
  await context.close();
  void code;
});
