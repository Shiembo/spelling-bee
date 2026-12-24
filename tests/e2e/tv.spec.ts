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

async function spellGuess(page: Page) {
  await expect(page.locator("#answer")).toBeEnabled({ timeout: 20_000 });
  await page.locator("#answer").fill("guess");
  await page.getByRole("button", { name: "Submit" }).click();
}

test("TV plus four players finish a game without leaking the word", async ({ browser }, testInfo) => {
  test.skip(testInfo.project.name !== "chromium-desktop", "The TV table run uses one Chromium desktop project.");
  test.setTimeout(120_000);

  const contexts = await Promise.all([0, 1, 2, 3, 4].map(() => browser.newContext({ viewport: { width: 1280, height: 800 } })));
  const pages = await Promise.all(contexts.map((context) => context.newPage()));
  const host = pages[0]!;
  const tv = pages[4]!;
  const payloads: string[] = [];
  tv.on("websocket", (socket) => {
    socket.on("framereceived", (frame) => payloads.push(String(frame.payload)));
  });

  const code = await createGame(host, "Ada", 3);
  await joinGame(pages[1]!, code, "Ben");
  await joinGame(pages[2]!, code, "Cara");
  await joinGame(pages[3]!, code, "Dev");

  await tv.goto(`/tv/${code}`);
  await expect(tv.getByTestId("tv-room-code")).toHaveText(code);
  await expect(tv.getByText("Ada")).toBeVisible();
  await expect(tv.locator("#tv-qr")).toBeVisible();
  await expect(host.locator(".players li")).toHaveCount(4);
  await expect(host.getByRole("link", { name: "Open TV screen" })).toBeVisible();

  for (const page of pages.slice(0, 4)) await page.getByRole("button", { name: /ready/i }).click();

  for (let round = 0; round < 3; round++) {
    await expect(tv.getByTestId("tv-answered")).toBeVisible({ timeout: 20_000 });
    const beforeReveal = payloads.filter((payload) => {
      try {
        const message = JSON.parse(payload) as { type?: string };
        return message.type !== "reveal" && message.type !== "podium" && message.type !== "leaderboard";
      } catch {
        return true;
      }
    }).join("\n");
    expect(beforeReveal.toLowerCase()).not.toContain("colour");
    expect(beforeReveal).not.toMatch(/"accepted"\s*:/);
    expect(await tv.getByTestId("tv-reveal-word").count()).toBe(0);
    for (const page of pages.slice(0, 4)) await spellGuess(page);
    await expect(host.getByTestId("reveal-word")).toBeVisible({ timeout: 20_000 });
    await expect(tv.getByTestId("tv-reveal-word")).toHaveText("colour", { timeout: 20_000 });
    if (round < 2) {
      await expect(tv.getByRole("heading", { name: "Scores" })).toBeVisible({ timeout: 15_000 });
    }
  }

  await expect(tv.getByTestId("tv-finale")).toBeVisible({ timeout: 15_000 });
  await host.getByRole("button", { name: "Skip" }).click();
  await expect(tv.getByRole("heading", { name: /win/i })).toBeVisible({ timeout: 10_000 });
  await expect(host.getByRole("button", { name: "Play again" })).toBeVisible();
  await expect(host.getByText("Ben")).toBeVisible();

  await Promise.all(contexts.map((context) => context.close()));
});

test("the TV code page changes a letter with the arrow keys", async ({ page }) => {
  await page.goto("/tv");
  await expect(page.getByRole("heading", { name: "Show a room" })).toBeVisible();
  await page.locator("#tv-code").press("ArrowUp");
  await expect(page.locator(".tv-code-slots span").nth(0)).toHaveText("B");
  await page.locator("#tv-code").press("ArrowRight");
  await page.locator("#tv-code").press("ArrowUp");
  await expect(page.locator(".tv-code-slots span").nth(1)).toHaveText("B");
  await page.locator("#tv-code").press("ArrowLeft");
  await page.locator("#tv-code").press("ArrowDown");
  await expect(page.locator(".tv-code-slots span").nth(0)).toHaveText("A");
});

test("the TV reconnects and a missing room is explained", async ({ browser }) => {
  const hostContext = await browser.newContext();
  const tvContext = await browser.newContext();
  const host = await hostContext.newPage();
  const tv = await tvContext.newPage();
  const code = await createGame(host, "Rae", 3);

  await tv.goto("/tv");
  await tv.locator("#tv-code").fill(code);
  await tv.getByRole("button", { name: "Open the room" }).click();
  await expect(tv.getByTestId("tv-room-code")).toHaveText(code);

  await tvContext.setOffline(true);
  await tv.waitForTimeout(800);
  await tvContext.setOffline(false);
  await expect(tv.getByTestId("tv-room-code")).toHaveText(code, { timeout: 15_000 });
  await expect(host.locator(".players li")).toHaveCount(1);

  await tv.goto("/tv/ZZZZZ");
  await expect(tv.getByTestId("tv-gone")).toBeVisible({ timeout: 10_000 });
  await expect(tv.getByText(/No game with that code/i)).toBeVisible();

  await host.getByRole("button", { name: "Leave" }).click();
  await tv.goto(`/tv/${code}`);
  await expect(tv.getByTestId("tv-gone")).toBeVisible({ timeout: 10_000 });

  await hostContext.close();
  await tvContext.close();
});

test("choosing the TV as speaker keeps the word off the other phones", async ({ browser }) => {
  const hostContext = await browser.newContext();
  const guestContext = await browser.newContext();
  const tvContext = await browser.newContext();
  const host = await hostContext.newPage();
  const guest = await guestContext.newPage();
  const tv = await tvContext.newPage();
  const payloads: string[] = [];
  tv.on("websocket", (socket) => {
    socket.on("framereceived", (frame) => payloads.push(String(frame.payload)));
  });

  const code = await createGame(host, "Reader", 3);
  await joinGame(guest, code, "Listener");
  await tv.goto(`/tv/${code}`);
  await expect(tv.getByTestId("tv-room-code")).toHaveText(code);
  await host.getByText("Room options").click();
  await host.getByRole("button", { name: "One device" }).click();
  await host.locator("#speaker-pick").selectOption("tv");
  await expect(host.getByText("One device reads the word: the TV.")).toBeVisible();
  await host.getByRole("button", { name: /ready/i }).click();
  await guest.getByRole("button", { name: /ready/i }).click();
  await expect(tv.getByRole("button", { name: "Turn sound on" })).toBeVisible({ timeout: 15_000 });
  await expect(guest.getByTestId("listen-state")).toHaveText("Listen to the TV.");
  await expect(guest.getByRole("button", { name: "Replay word" })).toHaveCount(0);
  await expect(host.locator("#answer")).toBeVisible();
  const before = payloads.join("\n");
  expect(before.toLowerCase()).not.toContain("colour");
  const audioUrls = [...before.matchAll(/\/audio\/[a-z0-9.]+/g)].map((match) => match[0]);
  expect(audioUrls.length).toBeGreaterThan(0);
  for (const url of audioUrls) expect(url).toMatch(/^\/audio\/[a-f0-9]+\.mp3$/);

  await hostContext.close();
  await guestContext.close();
  await tvContext.close();
});
