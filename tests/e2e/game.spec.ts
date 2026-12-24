import { expect, test, type Browser, type Page } from "@playwright/test";

async function createGame(page: Page, nickname: string, rounds = 3) {
  await page.goto("/");
  await page.getByRole("button", { name: "Create a game" }).click();
  await page.locator("#nickname").fill(nickname);
  await page.getByRole("button", { name: String(rounds), exact: true }).click();
  await page.getByRole("button", { name: "Open the room" }).click();
  await expect(page.getByTestId("room-code")).toBeVisible();
  await expect(page.getByText("British spelling is used. American spellings count too.")).toBeVisible();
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

async function ready(page: Page) {
  await page.getByRole("button", { name: /ready/i }).click();
}

async function spellCurrentWord(page: Page) {
  await expect(page.locator("#answer")).toBeEnabled({ timeout: 20_000 });
  // The word is not on the page yet. Tests that need the spelling read it only after reveal,
  // so during the round they submit a deliberate guess and continue.
  await page.locator("#answer").fill("guess");
  await page.getByRole("button", { name: "Submit" }).click();
}

async function playRoundGuessing(pages: Page[]) {
  for (const page of pages) await spellCurrentWord(page);
  await expect(pages[0]!.getByTestId("reveal-word")).toBeVisible({ timeout: 20_000 });
}

test("four players finish a game, including join by link and by code", async ({ browser }) => {
  const contexts = await Promise.all([0, 1, 2, 3].map(() => browser.newContext()));
  const pages = await Promise.all(contexts.map((context) => context.newPage()));
  const host = pages[0]!;
  const code = await createGame(host, "Ada", 3);

  await joinGame(pages[1]!, code, "Ben");
  await pages[2]!.goto(`/j/${code}`);
  await pages[2]!.locator("#nickname").fill("Cara");
  await pages[2]!.getByRole("button", { name: "Join", exact: true }).click();
  await expect(pages[2]!.getByTestId("room-code")).toHaveText(code);
  await joinGame(pages[3]!, code, "Dev");

  for (const page of pages) await ready(page);

  for (let round = 0; round < 3; round++) {
    await playRoundGuessing(pages);
    const word = (await host.getByTestId("reveal-word").innerText()).trim().split(",")[0]!.trim();
    expect(word.length).toBeGreaterThan(1);
    await expect(host.getByRole("heading", { name: "Scores" })).toBeVisible({ timeout: 15_000 });
  }

  await expect(host.getByRole("heading", { name: "Nobody cracked it this time." })).toBeVisible({ timeout: 20_000 });
  await expect(host.getByRole("button", { name: "Play again" })).toBeVisible();
  await host.getByRole("button", { name: "Play again" }).click();
  await expect(host.getByTestId("room-code")).toHaveText(code);
  await expect(host.getByText("Ben")).toBeVisible();

  await Promise.all(contexts.map((context) => context.close()));
});

test("solo play works and a refresh keeps the same seat", async ({ page }) => {
  const code = await createGame(page, "Solo", 3);
  await ready(page);
  await expect(page.locator("#answer")).toBeVisible({ timeout: 15_000 });
  await page.reload();
  await expect(page.getByText("Solo")).toBeVisible({ timeout: 10_000 });
  await expect(page.locator("#answer")).toBeVisible({ timeout: 15_000 });
  await spellCurrentWord(page);
  await expect(page.getByTestId("reveal-word")).toBeVisible({ timeout: 15_000 });
  expect(code).toHaveLength(5);
});

test("a dropped connection rejoins the same seat", async ({ page, context }) => {
  await createGame(page, "Rae", 3);
  await ready(page);
  await expect(page.locator("#answer")).toBeVisible({ timeout: 15_000 });
  await context.setOffline(true);
  await page.waitForTimeout(800);
  await context.setOffline(false);
  await page.reload();
  await expect(page.getByText("Rae")).toBeVisible({ timeout: 15_000 });
  await expect(page.locator("#answer")).toBeVisible({ timeout: 15_000 });
});

test("creator leaving hands the room to someone else", async ({ browser }) => {
  const hostContext = await browser.newContext();
  const guestContext = await browser.newContext();
  const host = await hostContext.newPage();
  const guest = await guestContext.newPage();
  const code = await createGame(host, "Host");
  await joinGame(guest, code, "Guest");
  await host.getByRole("button", { name: "Leave" }).click();
  await expect(guest.getByText("Guest is the host now.")).toBeVisible({ timeout: 10_000 });
  await expect(guest.locator(".players .meta", { hasText: "Host · You" })).toBeVisible();
  await hostContext.close();
  await guestContext.close();
});

test("a late player joins from the next round", async ({ browser }) => {
  const a = await browser.newContext();
  const b = await browser.newContext();
  const host = await a.newPage();
  const late = await b.newPage();
  const code = await createGame(host, "Early", 3);
  await ready(host);
  await expect(host.locator("#answer")).toBeVisible({ timeout: 15_000 });
  await joinGame(late, code, "Late");
  await expect(late.getByText(/next word/i)).toBeVisible();
  await spellCurrentWord(host);
  await expect(host.getByTestId("reveal-word")).toBeVisible({ timeout: 15_000 });
  await expect(late.locator("#answer")).toBeVisible({ timeout: 20_000 });
  await a.close();
  await b.close();
});

test("websocket traffic does not reveal the word before the reveal", async ({ page }) => {
  const payloads: string[] = [];
  page.on("websocket", (socket) => {
    socket.on("framereceived", (frame) => payloads.push(String(frame.payload)));
  });
  await createGame(page, "Spy", 3);
  await ready(page);
  await expect(page.locator("#answer")).toBeEnabled({ timeout: 20_000 });
  const before = payloads.join("\n");
  expect(before).not.toMatch(/"word"\s*:\s*"/);
  expect(before).not.toMatch(/"accepted"\s*:/);
  expect(before).not.toMatch(/"accept"\s*:/);
  const audioUrls = [...before.matchAll(/\/audio\/[a-z0-9.]+/g)].map((match) => match[0]);
  expect(audioUrls.length).toBeGreaterThan(0);
  for (const url of audioUrls) expect(url).toMatch(/^\/audio\/[a-f0-9]+\.mp3$/);
  await page.locator("#answer").fill("guess");
  await page.getByRole("button", { name: "Submit" }).click();
  await expect(page.getByTestId("reveal-word")).toBeVisible({ timeout: 15_000 });
  const word = (await page.getByTestId("reveal-word").innerText()).trim().toLowerCase();
  expect(before.toLowerCase()).not.toContain(word);
  const also = page.getByTestId("also-spelling");
  if (await also.count()) {
    const line = (await also.innerText()).toLowerCase();
    const american = line.split("also")[1]?.trim();
    if (american) expect(before.toLowerCase()).not.toContain(american);
  }
});

test("an American spelling is marked correct and both spellings are shown", async ({ page }) => {
  await createGame(page, "Sam", 3);
  await ready(page);
  await expect(page.locator("#answer")).toBeEnabled({ timeout: 20_000 });
  await expect(page.getByText(/also color/i)).toHaveCount(0);
  await page.locator("#answer").fill("color");
  await page.getByRole("button", { name: "Submit" }).click();
  await expect(page.getByTestId("reveal-word")).toHaveText("colour", { timeout: 15_000 });
  await expect(page.getByTestId("also-spelling")).toHaveText("colour, also color");
  await expect(page.getByText(/Correct\./)).toBeVisible();
  const marks = page.locator(".attempt span");
  await expect(marks).toHaveCount(5);
  for (let i = 0; i < 5; i++) await expect(marks.nth(i)).toHaveClass(/ok/);
  await expect(page.locator(".attempt .bad, .attempt .extra, .attempt .missing")).toHaveCount(0);
});

test("one device reads the word and the others are told to listen", async ({ browser }) => {
  const hostContext = await browser.newContext();
  const guestContext = await browser.newContext();
  const host = await hostContext.newPage();
  const guest = await guestContext.newPage();
  const code = await createGame(host, "Reader", 3);
  await joinGame(guest, code, "Listener");
  await host.getByText("Room options").click();
  await host.getByRole("button", { name: "One device" }).click();
  await expect(host.getByText("One device reads the word: Reader.")).toBeVisible();
  await ready(host);
  await ready(guest);
  await expect(host.getByRole("button", { name: "Replay word" })).toBeVisible({ timeout: 15_000 });
  await expect(guest.getByTestId("listen-state")).toHaveText("Listen to Reader.");
  await expect(guest.getByRole("button", { name: "Replay word" })).toHaveCount(0);
  await expect(guest.locator("#answer")).toBeVisible();
  await hostContext.close();
  await guestContext.close();
});

test("the last word is announced as double points and emoji reactions stay off the answer box", async ({ browser }) => {
  const hostContext = await browser.newContext();
  const guestContext = await browser.newContext();
  const host = await hostContext.newPage();
  const guest = await guestContext.newPage();
  const code = await createGame(host, "Hosta", 3);
  await joinGame(guest, code, "Guesta");
  await guest.getByRole("button", { name: "React 👏" }).click();
  await expect(host.getByText("Guesta: 👏")).toBeVisible();
  await ready(host);
  await ready(guest);
  await expect(host.locator("#answer")).toBeVisible({ timeout: 15_000 });
  await expect(host.getByRole("button", { name: "React 👏" })).toHaveCount(0);
  await playRoundGuessing([host, guest]);
  await host.getByRole("button", { name: "React 🎉" }).click();
  await expect(guest.getByText("Hosta: 🎉")).toBeVisible();
  await expect(host.getByRole("heading", { name: "Scores" })).toBeVisible({ timeout: 15_000 });
  await playRoundGuessing([host, guest]);
  await expect(host.getByTestId("double-soon")).toBeVisible({ timeout: 15_000 });
  await expect(host.getByTestId("double-points")).toBeVisible({ timeout: 15_000 });
  await hostContext.close();
  await guestContext.close();
});

test("the host can skip the winner finale", async ({ page }) => {
  await createGame(page, "Solo", 3);
  await ready(page);
  for (let round = 0; round < 3; round++) {
    await spellCurrentWord(page);
    await expect(page.getByTestId("reveal-word")).toBeVisible({ timeout: 15_000 });
    if (round < 2) await expect(page.getByRole("heading", { name: "Scores" })).toBeVisible({ timeout: 15_000 });
  }
  await expect(page.getByTestId("finale")).toBeVisible({ timeout: 15_000 });
  await page.getByRole("button", { name: "Skip" }).click();
  await expect(page.getByRole("heading", { name: "Nobody cracked it this time." })).toBeVisible();
  await expect(page.getByRole("button", { name: "Play again" })).toBeVisible();
});

async function delaySockets(page: Page, ms: number) {
  await page.addInitScript((delay) => {
    const Real = window.WebSocket;
    class DelayedSocket {
      static CONNECTING = 0;
      static OPEN = 1;
      static CLOSING = 2;
      static CLOSED = 3;
      readyState = 0;
      listeners = new Map();
      real = null;
      constructor(url, protocols) {
        window.setTimeout(() => {
          const real = protocols ? new Real(url, protocols) : new Real(String(url));
          this.real = real;
          real.addEventListener("open", () => {
            this.readyState = real.readyState;
            this.emit("open", new Event("open"));
          });
          real.addEventListener("message", (event) => {
            this.emit("message", new MessageEvent("message", { data: event.data }));
          });
          real.addEventListener("close", () => {
            this.readyState = real.readyState;
            this.emit("close", new Event("close"));
          });
          real.addEventListener("error", () => this.emit("error", new Event("error")));
        }, delay);
      }
      addEventListener(type, listener) {
        const set = this.listeners.get(type) ?? new Set();
        set.add(listener);
        this.listeners.set(type, set);
      }
      send(data) {
        this.real?.send(data);
      }
      close() {
        this.real?.close();
      }
      emit(type, event) {
        for (const listener of this.listeners.get(type) ?? []) listener(event);
      }
    }
    window.WebSocket = DelayedSocket;
  }, ms);
}

test("a delayed connection still creates a room and keeps the typed nickname", async ({ page }) => {
  await delaySockets(page, 3500);
  await page.goto("/");
  await page.getByRole("button", { name: "Create a game" }).click();
  await page.locator("#nickname").fill("Mira");
  await page.locator("#nickname").focus();
  await page.waitForTimeout(3800);
  await expect(page.locator("#nickname")).toHaveValue("Mira");
  await expect(page.locator("#nickname")).toBeFocused();
  await page.getByRole("button", { name: "Open the room" }).click();
  await expect(page.getByTestId("room-code")).toBeVisible({ timeout: 10_000 });
});

test("creating while the socket is still connecting opens the room", async ({ page }) => {
  await delaySockets(page, 3500);
  await page.goto("/");
  await page.getByRole("button", { name: "Create a game" }).click();
  await page.locator("#nickname").fill("Ada");
  await page.getByRole("button", { name: "Open the room" }).click();
  await expect(page.getByRole("button", { name: "Connecting" })).toBeVisible();
  await expect(page.getByTestId("room-code")).toBeVisible({ timeout: 10_000 });
});

test("a delayed connection still joins from a link", async ({ browser }) => {
  const hostContext = await browser.newContext();
  const guestContext = await browser.newContext();
  const host = await hostContext.newPage();
  const guest = await guestContext.newPage();
  const code = await createGame(host, "Hosta", 3);
  await delaySockets(guest, 3500);
  await guest.goto(`/j/${code}`);
  await guest.locator("#nickname").fill("Linka");
  await guest.getByRole("button", { name: "Join", exact: true }).click();
  await expect(guest.getByRole("button", { name: "Connecting" })).toBeVisible();
  await expect(guest.getByTestId("room-code")).toHaveText(code, { timeout: 10_000 });
  await expect(guest.getByText("Linka")).toBeVisible();
  await hostContext.close();
  await guestContext.close();
});

test("a connection that never opens shows a retry", async ({ page }) => {
  await page.addInitScript(() => {
    class DeadSocket {
      readyState = 0;
      addEventListener() {}
      send() {}
      close() {}
    }
    DeadSocket.CONNECTING = 0;
    DeadSocket.OPEN = 1;
    DeadSocket.CLOSING = 2;
    DeadSocket.CLOSED = 3;
    window.WebSocket = DeadSocket;
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Create a game" }).click();
  await page.locator("#nickname").fill("Noor");
  await page.getByRole("button", { name: "Open the room" }).click();
  await expect(page.getByText("Could not connect. Check the connection and try again.")).toBeVisible({ timeout: 12_000 });
  await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
  await expect(page.locator("#nickname")).toHaveValue("Noor");
});

test("invalid code and duplicate nickname show a clear message", async ({ browser }) => {
  const first = await browser.newContext();
  const second = await browser.newContext();
  const third = await browser.newContext();
  const host = await first.newPage();
  const code = await createGame(host, "Mina");
  const dup = await second.newPage();
  await dup.goto("/");
  await dup.getByRole("button", { name: "Join with a code" }).click();
  await dup.locator("#code").fill(code);
  await dup.locator("#nickname").fill("Mina");
  await dup.getByRole("button", { name: "Join", exact: true }).click();
  await expect(dup.getByText(/already taken/i)).toBeVisible();
  const missing = await third.newPage();
  await missing.goto("/");
  await missing.getByRole("button", { name: "Join with a code" }).click();
  await missing.locator("#code").fill("ZZZZZ");
  await missing.locator("#nickname").fill("Noor");
  await missing.getByRole("button", { name: "Join", exact: true }).click();
  await expect(missing.getByText(/No game with that code/i)).toBeVisible();
  await first.close();
  await second.close();
  await third.close();
});

void (null as unknown as Browser);
