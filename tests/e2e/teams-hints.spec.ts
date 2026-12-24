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

async function spell(page: Page, text: string) {
  await expect(page.locator("#answer")).toBeEnabled({ timeout: 20_000 });
  await page.locator("#answer").fill(text);
  await page.getByRole("button", { name: "Submit" }).click();
}

test("team mode off leaves the lobby without team standings", async ({ page }) => {
  await createGame(page, "Solo");
  await expect(page.getByTestId("team-panel")).toBeVisible();
  await expect(page.getByRole("button", { name: "Teams off" })).toBeVisible();
  await expect(page.getByTestId("team-standings")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Foxes/ })).toHaveCount(0);
});

test("teams can be picked and shuffled, then the winning team is crowned", async ({ browser }) => {
  const hostContext = await browser.newContext();
  const guestContext = await browser.newContext();
  const host = await hostContext.newPage();
  const guest = await guestContext.newPage();
  const code = await createGame(host, "Ada", 3);
  await joinGame(guest, code, "Ben");

  await host.getByRole("button", { name: "Teams on" }).click();
  await expect(host.getByRole("button", { name: /Foxes/ })).toBeVisible();
  await expect(guest.getByText("Teams are on.")).toBeVisible();
  await host.getByRole("button", { name: /Foxes/ }).click();
  await guest.getByRole("button", { name: /Herons/ }).click();
  await expect(host.locator(".players .meta", { hasText: "Foxes" })).toBeVisible();
  await expect(guest.locator(".players .meta", { hasText: "Herons" })).toBeVisible();
  await host.getByRole("button", { name: "Shuffle teams" }).click();
  await expect(host.locator(".players li")).toHaveCount(2);

  await host.getByRole("button", { name: /ready/i }).click();
  await guest.getByRole("button", { name: /ready/i }).click();

  for (let round = 0; round < 3; round++) {
    await spell(host, "colour");
    await spell(guest, "guess");
    await expect(host.getByTestId("reveal-word")).toBeVisible({ timeout: 20_000 });
    if (round < 2) {
      await expect(host.getByRole("heading", { name: "Scores" })).toBeVisible({ timeout: 15_000 });
      await expect(host.getByTestId("team-standings")).toBeVisible();
      await expect(host.getByTestId("team-standings")).toContainText("Foxes");
      await expect(host.getByTestId("team-standings")).toContainText("Herons");
    }
  }

  await expect(host.getByTestId("finale")).toBeVisible({ timeout: 15_000 });
  await host.getByRole("button", { name: "Skip" }).click();
  await expect(host.getByRole("heading", { name: /win\./ })).toBeVisible();
  await expect(host.getByTestId("team-standings")).toBeVisible();
  await expect(host.locator(".podium")).toContainText("Ada");
  await expect(host.getByRole("button", { name: "Play again" })).toBeVisible();

  await hostContext.close();
  await guestContext.close();
});

test("a hint stays private, scores half, and still halves the doubled final word", async ({ browser }) => {
  const hostContext = await browser.newContext();
  const guestContext = await browser.newContext();
  const host = await hostContext.newPage();
  const guest = await guestContext.newPage();
  const guestFrames: string[] = [];
  guest.on("websocket", (socket) => {
    socket.on("framereceived", (frame) => guestFrames.push(String(frame.payload)));
  });
  const hostFrames: string[] = [];
  host.on("websocket", (socket) => {
    socket.on("framereceived", (frame) => hostFrames.push(String(frame.payload)));
  });

  const code = await createGame(host, "Ada", 3);
  await joinGame(guest, code, "Ben");
  await host.getByRole("button", { name: /ready/i }).click();
  await guest.getByRole("button", { name: /ready/i }).click();

  for (let round = 0; round < 2; round++) {
    await spell(host, "colour");
    await spell(guest, "colour");
    await expect(host.getByTestId("reveal-word")).toHaveText("colour", { timeout: 20_000 });
    await expect(host.getByRole("heading", { name: "Scores" })).toBeVisible({ timeout: 15_000 });
  }

  await expect(host.getByTestId("double-points")).toBeVisible({ timeout: 20_000 });
  await expect(host.locator("#answer")).toBeEnabled({ timeout: 20_000 });
  const hostMark = hostFrames.length;
  const guestMark = guestFrames.length;
  await host.getByRole("button", { name: "Use your hint" }).click();
  await expect(host.getByTestId("hint")).toHaveText("Starts with C · 6 letters. This word scores half.");
  await expect(guest.getByTestId("hint")).toHaveCount(0);
  await expect(guest.getByRole("button", { name: "Use your hint" })).toBeVisible();
  expect((await host.locator("body").innerText()).toLowerCase()).not.toContain("colour");
  expect((await guest.locator("body").innerText()).toLowerCase()).not.toContain("colour");

  const hintRound = `${hostFrames.slice(hostMark).join("\n")}\n${guestFrames.slice(guestMark).join("\n")}`.toLowerCase();
  expect(hintRound).not.toContain("colour");
  expect(hintRound).not.toContain("\"color\"");
  expect(guestFrames.slice(guestMark).join("\n")).not.toContain("firstLetter");
  expect(hostFrames.slice(hostMark).join("\n")).toContain("\"firstLetter\":\"C\"");
  expect(hostFrames.slice(hostMark).join("\n")).toContain("\"length\":6");

  await spell(host, "colour");
  await spell(guest, "colour");
  await expect(host.getByTestId("reveal-word")).toHaveText("colour", { timeout: 20_000 });
  const hostPoints = Number((await host.locator(".score-chips li").filter({ hasText: "Ada" }).locator("strong").innerText()).replace("+", ""));
  const guestPoints = Number((await guest.locator(".score-chips li").filter({ hasText: "Ben" }).locator("strong").innerText()).replace("+", ""));
  expect(guestPoints).toBeGreaterThanOrEqual(1000);
  expect(hostPoints).toBeGreaterThan(0);
  expect(hostPoints).toBeLessThanOrEqual(guestPoints);

  await hostContext.close();
  await guestContext.close();
});

test("a player dropping mid-game does not stop team scoring", async ({ browser }) => {
  const contexts = await Promise.all([0, 1, 2].map(() => browser.newContext()));
  const pages = await Promise.all(contexts.map((context) => context.newPage()));
  const host = pages[0]!;
  const code = await createGame(host, "Ada", 3);
  await joinGame(pages[1]!, code, "Ben");
  await joinGame(pages[2]!, code, "Cara");
  await host.getByRole("button", { name: "Teams on" }).click();
  await expect(host.getByRole("button", { name: /Foxes/ })).toBeVisible();
  await Promise.all(pages.map((page) => page.locator("#ready").evaluate((button) => (button as HTMLButtonElement).click())));
  await expect(host.locator("#answer")).toBeEnabled({ timeout: 20_000 });

  await contexts[2]!.close();
  await host.waitForTimeout(2_000);
  await spell(host, "colour");
  await spell(pages[1]!, "colour");
  await expect(host.getByTestId("reveal-word")).toBeVisible({ timeout: 8_000 });
  await expect(host.getByRole("heading", { name: "Scores" })).toBeVisible({ timeout: 15_000 });
  await expect(host.getByTestId("team-standings")).toBeVisible();
  await expect(host.locator(".board li")).toHaveCount(3);

  for (let round = 0; round < 2; round++) {
    await spell(host, "colour");
    await spell(pages[1]!, "guess");
    await expect(host.getByTestId("reveal-word")).toBeVisible({ timeout: 20_000 });
    if (round === 0) await expect(host.getByRole("heading", { name: "Scores" })).toBeVisible({ timeout: 15_000 });
  }

  await expect(host.getByTestId("finale")).toBeVisible({ timeout: 15_000 });
  await host.getByRole("button", { name: "Skip" }).click();
  await expect(host.getByTestId("team-standings")).toBeVisible();
  await expect(host.locator(".podium")).toContainText("Ada");
  await contexts[0]!.close();
  await contexts[1]!.close();
});

test("twenty players finish a team game after one drop", async ({ browser }, testInfo) => {
  test.skip(testInfo.project.name !== "chromium-desktop", "The 20-player team run uses one Chromium desktop project.");
  test.setTimeout(180_000);

  const names = Array.from({ length: 20 }, (_, index) => `TeamPlayer${String(index + 1).padStart(2, "0")}`);
  const contexts = await Promise.all(names.map(() => browser.newContext({ viewport: { width: 1280, height: 800 } })));
  const pages = await Promise.all(contexts.map((context) => context.newPage()));
  const host = pages[0]!;
  const code = await createGame(host, names[0]!, 3);

  for (let index = 1; index < pages.length; index++) {
    await joinGame(pages[index]!, code, names[index]!);
  }
  await expect(host.locator(".players li")).toHaveCount(20);
  await host.getByRole("button", { name: "Teams on" }).click();
  await host.getByRole("button", { name: "4 teams" }).click();
  await expect(host.getByRole("button", { name: /Otters/ })).toBeVisible();
  await host.getByRole("button", { name: "Shuffle teams" }).click();
  await expect(host.locator(".players .meta", { hasText: /Foxes|Herons|Badgers|Otters/ }).first()).toBeVisible();

  await Promise.all(pages.map((page) => page.locator("#ready").evaluate((button) => (button as HTMLButtonElement).click())));
  await expect(host.locator("#answer")).toBeEnabled({ timeout: 20_000 });

  await contexts[7]!.close();
  const remaining = pages.filter((_, index) => index !== 7);

  for (let round = 0; round < 3; round++) {
    for (const page of remaining) {
      await expect(page.locator("#answer")).toBeEnabled({ timeout: 25_000 });
      await page.locator("#answer").fill(round === 0 && page === host ? "colour" : "guess");
      await page.getByRole("button", { name: "Submit" }).click();
    }
    await expect(host.getByTestId("reveal-word")).toBeVisible({ timeout: 25_000 });
    if (round < 2) {
      await expect(host.getByRole("heading", { name: "Scores" })).toBeVisible({ timeout: 15_000 });
      await expect(host.getByTestId("team-standings").locator("li")).toHaveCount(4);
      await expect(host.locator(".board li")).toHaveCount(20);
    }
  }

  await expect(host.getByTestId("finale")).toBeVisible({ timeout: 15_000 });
  await host.getByRole("button", { name: "Skip" }).click();
  await expect(host.getByTestId("team-standings")).toBeVisible();
  await expect(host.locator(".podium")).toContainText(names[0]!);
  await expect(host.getByRole("heading", { name: /win\./ })).toBeVisible();

  await Promise.all(contexts.filter((_, index) => index !== 7).map((context) => context.close()));
});
