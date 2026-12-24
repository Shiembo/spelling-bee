import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";

interface FixtureQuestion {
  question: string;
  answer: string;
}

const answers = new Map<string, string>();
const questionDir = join(process.cwd(), "data", "knowledge");
for (const file of readdirSync(questionDir)) {
  const questions = JSON.parse(readFileSync(join(questionDir, file), "utf8")) as FixtureQuestion[];
  for (const question of questions) answers.set(question.question, question.answer);
}

async function createKnowledge(page: Page, nickname: string) {
  await page.goto("/");
  await page.getByRole("button", { name: "Create a game" }).click();
  await page.locator("#nickname").fill(nickname);
  await page.getByRole("button", { name: "General Knowledge" }).click();
  await expect(page.getByRole("button", { name: "Mix it up" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Biology" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Cameroon" })).toBeVisible();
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

async function answerKnowledge(page: Page) {
  await expect(page.getByTestId("knowledge-question")).toBeVisible({ timeout: 20_000 });
  await expect(page.locator("#answer")).toBeEnabled({ timeout: 20_000 });
  const prompt = (await page.getByTestId("knowledge-question").innerText()).trim();
  const answer = answers.get(prompt);
  expect(answer, prompt).toBeTruthy();
  await page.locator("#answer").fill(answer!);
  await page.getByRole("button", { name: "Submit" }).click();
}

async function playThree(pages: Page[]) {
  for (let round = 0; round < 3; round++) {
    for (const page of pages) await answerKnowledge(page);
    await expect(pages[0]!.getByTestId("reveal-answer")).toBeVisible({ timeout: 15_000 });
    await expect(pages[0]!.getByTestId("knowledge-fact")).toBeVisible();
    if (round < 2) await expect(pages[0]!.getByRole("heading", { name: "Scores" })).toBeVisible({ timeout: 15_000 });
  }
  await expect(pages[0]!.getByTestId("finale")).toBeVisible({ timeout: 15_000 });
  await pages[0]!.getByRole("button", { name: "Skip" }).click();
  await expect(pages[0]!.getByRole("heading", { name: /win/i })).toBeVisible();
}

test("general knowledge plays with teams off, a late join and a reconnect", async ({ browser }) => {
  const contexts = await Promise.all([0, 1, 2].map(() => browser.newContext()));
  const pages = await Promise.all(contexts.map((context) => context.newPage()));
  const host = pages[0]!;
  const code = await createKnowledge(host, "Ada");
  await joinGame(pages[1]!, code, "Ben");
  await host.getByRole("button", { name: /ready/i }).click();
  await pages[1]!.getByRole("button", { name: /ready/i }).click();
  await expect(host.getByTestId("knowledge-question")).toBeVisible({ timeout: 15_000 });
  await expect(host.locator("#answer")).not.toHaveAttribute("inputmode", "numeric");

  await joinGame(pages[2]!, code, "Cara");
  await expect(pages[2]!.getByText(/next question/i)).toBeVisible();

  await contexts[1]!.setOffline(true);
  await pages[1]!.waitForTimeout(500);
  await contexts[1]!.setOffline(false);
  await pages[1]!.reload();
  await expect(pages[1]!.getByTestId("knowledge-question")).toBeVisible({ timeout: 15_000 });

  await answerKnowledge(host);
  await answerKnowledge(pages[1]!);
  await expect(host.getByTestId("reveal-answer")).toBeVisible({ timeout: 15_000 });
  await expect(host.getByTestId("knowledge-first")).toContainText(/First:/);
  await expect(host.getByRole("heading", { name: "Scores" })).toBeVisible({ timeout: 15_000 });
  await answerKnowledge(host);
  await answerKnowledge(pages[1]!);
  await answerKnowledge(pages[2]!);
  await expect(host.getByRole("heading", { name: "Scores" })).toBeVisible({ timeout: 15_000 });
  await answerKnowledge(host);
  await answerKnowledge(pages[1]!);
  await answerKnowledge(pages[2]!);
  await expect(host.getByTestId("finale")).toBeVisible({ timeout: 15_000 });
  await host.getByRole("button", { name: "Skip" }).click();
  await expect(host.getByRole("heading", { name: /win/i })).toBeVisible();
  await expect(host.getByRole("heading", { name: "The questions" })).toBeVisible();
  await Promise.all(contexts.map((context) => context.close()));
});

test("general knowledge plays with teams on", async ({ browser }) => {
  const contexts = await Promise.all([0, 1].map(() => browser.newContext()));
  const pages = await Promise.all(contexts.map((context) => context.newPage()));
  const host = pages[0]!;
  const code = await createKnowledge(host, "Dee");
  await joinGame(pages[1]!, code, "Eve");
  await host.getByRole("button", { name: "Teams on" }).click();
  await expect(host.locator("[data-pick-team]").first()).toBeVisible();
  await host.locator("[data-pick-team]").nth(0).click();
  await pages[1]!.getByText("Room settings").click();
  await expect(pages[1]!.locator("[data-pick-team]").first()).toBeVisible();
  await pages[1]!.locator("[data-pick-team]").nth(1).click();
  await host.getByRole("button", { name: /ready/i }).click();
  await pages[1]!.getByRole("button", { name: /ready/i }).click();
  await playThree(pages);
  await Promise.all(contexts.map((context) => context.close()));
});

test("the TV screen shows a general knowledge question, then the answer and fact", async ({ browser }) => {
  const hostContext = await browser.newContext();
  const tvContext = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const host = await hostContext.newPage();
  const tv = await tvContext.newPage();
  const payloads: string[] = [];
  tv.on("websocket", (socket) => {
    socket.on("framereceived", (frame) => payloads.push(String(frame.payload)));
  });
  const code = await createKnowledge(host, "Gus");
  await tv.goto(`/tv/${code}`);
  await expect(tv.getByTestId("tv-room-code")).toHaveText(code);
  await expect(tv.getByText(/Mix it up/)).toBeVisible();
  await host.getByRole("button", { name: /ready/i }).click();
  await expect(tv.getByTestId("tv-question")).toBeVisible({ timeout: 20_000 });
  await expect(tv.getByRole("heading", { name: "Question" })).toBeVisible();
  const prompt = (await tv.getByTestId("tv-question").innerText()).trim();
  const answer = answers.get(prompt);
  expect(answer, prompt).toBeTruthy();
  const before = payloads.filter((payload) => {
    try {
      return (JSON.parse(payload) as { type?: string }).type !== "reveal";
    } catch {
      return true;
    }
  }).join("\n");
  expect(before).not.toMatch(/"knowledgeAnswer"\s*:/);
  expect(before).not.toMatch(/"fact"\s*:/);
  await expect(tv.getByTestId("tv-reveal-answer")).toHaveCount(0);
  await answerKnowledge(host);
  await expect(tv.getByTestId("tv-reveal-answer")).toHaveText(answer!, { timeout: 15_000 });
  await expect(tv.getByTestId("tv-knowledge-fact")).not.toHaveText("");
  await hostContext.close();
  await tvContext.close();
});

test("knowledge traffic does not reveal the answer before the reveal", async ({ page }) => {
  const payloads: string[] = [];
  page.on("websocket", (socket) => {
    socket.on("framereceived", (frame) => payloads.push(String(frame.payload)));
  });
  await createKnowledge(page, "Fay");
  await page.getByRole("button", { name: /ready/i }).click();
  await expect(page.locator("#answer")).toBeEnabled({ timeout: 20_000 });
  const before = payloads.join("\n");
  expect(before).toMatch(/"prompt"\s*:/);
  expect(before).not.toMatch(/"knowledgeAnswer"\s*:/);
  expect(before).not.toMatch(/"fact"\s*:/);
  const prompt = (await page.getByTestId("knowledge-question").innerText()).trim();
  const answer = answers.get(prompt)!;
  expect(before.toLowerCase()).not.toContain(`"knowledgeanswer":"${answer.toLowerCase()}"`);
});
