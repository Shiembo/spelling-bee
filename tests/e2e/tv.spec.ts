import { expect, test, type Page } from "@playwright/test";
import path from "node:path";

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

  await expect(tv.getByRole("heading", { name: "No points this time. Play again?" })).toBeVisible({ timeout: 15_000 });
  await expect(tv.locator(".tv-podium")).toHaveCount(0);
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

async function decodeQr(page: Page, png: Buffer): Promise<string | null> {
  await page.addScriptTag({ path: path.join(process.cwd(), "tests/e2e/jsQR.js") });
  return page.evaluate(async (b64) => {
    const image = new Image();
    image.src = `data:image/png;base64,${b64}`;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext("2d");
    if (!context) return null;
    context.drawImage(image, 0, 0);
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
    const decode = (window as unknown as { jsQR: (data: Uint8ClampedArray, width: number, height: number) => { data: string } | null }).jsQR;
    return decode(pixels.data, pixels.width, pixels.height)?.data ?? null;
  }, png.toString("base64"));
}

async function lobbyFits(tv: Page) {
  const panel = await tv.locator(".tv-panel").boundingBox();
  const qr = await tv.locator("#tv-qr").boundingBox();
  expect(panel).toBeTruthy();
  expect(qr).toBeTruthy();
  expect(qr!.x).toBeGreaterThanOrEqual(panel!.x - 1);
  expect(qr!.y).toBeGreaterThanOrEqual(panel!.y - 1);
  expect(qr!.x + qr!.width).toBeLessThanOrEqual(panel!.x + panel!.width + 1);
  expect(qr!.y + qr!.height).toBeLessThanOrEqual(panel!.y + panel!.height + 1);
  const cards = tv.locator(".tv-player");
  const count = await cards.count();
  expect(count).toBeGreaterThan(0);
  for (let i = 0; i < count; i++) {
    const card = await cards.nth(i).boundingBox();
    expect(card).toBeTruthy();
    expect(card!.y + card!.height).toBeLessThanOrEqual(panel!.y + panel!.height + 1);
    expect(card!.x).toBeGreaterThanOrEqual(panel!.x - 1);
    expect(card!.x + card!.width).toBeLessThanOrEqual(panel!.x + panel!.width + 1);
    const clipped = await cards.nth(i).evaluate((node) => node.scrollHeight > node.clientHeight + 2 || node.scrollWidth > node.clientWidth + 2);
    expect(clipped).toBe(false);
  }
}

test("the waiting-room QR scans and the lobby stays inside the panel", async ({ browser }, testInfo) => {
  test.skip(testInfo.project.name !== "chromium-desktop", "Lobby fit and QR scans are checked on desktop Chrome.");
  test.setTimeout(180_000);
  const viewports = [
    { width: 1920, height: 1080 },
    { width: 1366, height: 768 },
    { width: 1280, height: 720 },
    { width: 1366, height: 650 },
  ];
  for (const count of [2, 6, 20]) {
    const phones = await Promise.all(Array.from({ length: count }, () => browser.newPage({ viewport: { width: 390, height: 844 } })));
    const code = await createGame(phones[0]!, "Ada");
    for (let i = 1; i < count; i++) await joinGame(phones[i]!, code, `P${i + 1}`);
    const tv = await browser.newPage({ viewport: viewports[0] });
    await tv.goto(`/tv/${code}`);
    await expect(tv.getByTestId("tv-room-code")).toHaveText(code);
    await expect(tv.locator("#tv-qr")).toBeVisible();
    await expect(tv.locator(".tv-player")).toHaveCount(count);
    for (const viewport of viewports) {
      await tv.setViewportSize(viewport);
      await tv.waitForTimeout(250);
      await lobbyFits(tv);
      if ((viewport.width === 1920 && viewport.height === 1080) || (viewport.width === 1366 && viewport.height === 768)) {
        const shot = await tv.screenshot();
        const decoded = await decodeQr(tv, shot);
        expect(decoded).toBe(`${new URL(tv.url()).origin}/j/${code}`);
      }
    }
    await tv.close();
    await Promise.all(phones.map((page) => page.close()));
  }
});

test("the TV winner screen keeps every label clear of the bees at each screen size", async ({ browser }, testInfo) => {
  test.skip(testInfo.project.name !== "chromium-desktop", "The TV layout run uses one Chromium desktop project.");
  test.setTimeout(150_000);
  const contexts = await Promise.all([0, 1, 2, 3].map(() => browser.newContext({ viewport: { width: 1920, height: 1080 } })));
  const pages = await Promise.all(contexts.map((context) => context.newPage()));
  const players = pages.slice(0, 3);
  const tv = pages[3]!;
  const code = await createGame(players[0]!, "Ada", 3);
  await joinGame(players[1]!, code, "Ben");
  await joinGame(players[2]!, code, "Cara");
  await tv.goto(`/tv/${code}`);
  for (const page of players) await page.getByRole("button", { name: /ready/i }).click();
  for (let round = 0; round < 3; round++) {
    for (const page of players) {
      await expect(page.locator("#answer")).toBeEnabled({ timeout: 25_000 });
      await page.locator("#answer").fill("colour");
      await page.getByRole("button", { name: "Submit" }).click();
    }
    await expect(tv.getByTestId("tv-reveal-word")).toBeVisible({ timeout: 20_000 });
    await expect(tv.getByTestId("tv-reveal-word")).toHaveCount(0, { timeout: 20_000 });
  }
  await expect(tv.locator(".tv-place")).toHaveCount(3, { timeout: 30_000 });
  for (const [width, height] of [[1920, 1080], [1366, 768], [1280, 720], [1366, 650]] as const) {
    await tv.setViewportSize({ width, height });
    await tv.waitForTimeout(250);
    const faults = await tv.evaluate(() => [...document.querySelectorAll(".tv-place")].flatMap((place) => {
      const bee = place.querySelector(".avatar svg")!.getBoundingClientRect();
      const label = place.querySelector(".tv-kicker")!.getBoundingClientRect();
      const box = place.getBoundingClientRect();
      const found: string[] = [];
      if (bee.bottom > label.top + 2) found.push(`bee ${bee.bottom} over label ${label.top}`);
      if (bee.top < box.top - 2) found.push(`bee ${bee.top} cut off at ${box.top}`);
      return found;
    }));
    await tv.screenshot({ path: testInfo.outputPath(`winner-${width}x${height}.png`) });
    expect(faults, `${width}x${height}`).toEqual([]);
  }
  await Promise.all(contexts.map((context) => context.close()));
});
