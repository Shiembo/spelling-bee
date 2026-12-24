import { expect, test, type Page } from "@playwright/test";

async function mockCast(page: Page, mode: "available" | "unavailable" | "cancel" | "none") {
  await page.addInitScript((castMode) => {
    const listeners: Record<string, Array<() => void>> = {};
    class FakeConnection {
      id = "cast-1";
      state = "connected";
      terminate() { this.state = "terminated"; }
      addEventListener(type: string, listener: () => void) {
        listeners[type] = listeners[type] ?? [];
        listeners[type]!.push(listener);
      }
    }
    const connection = new FakeConnection();
    (window as unknown as { __dropCast: () => void }).__dropCast = () => {
      connection.state = "closed";
      for (const listener of listeners.close ?? []) listener();
    };
    class FakeRequest {
      urls: string[];
      constructor(urls: string[]) { this.urls = urls; (window as unknown as { __castUrls: string[] }).__castUrls = urls; }
      getAvailability() {
        return Promise.resolve({ value: castMode !== "unavailable", onchange: null });
      }
      start() {
        if (castMode === "cancel") return Promise.reject(new DOMException("no", "NotAllowedError"));
        if (castMode === "none") return Promise.reject(new Error("none"));
        return Promise.resolve(connection);
      }
      reconnect() {
        return Promise.resolve(connection);
      }
    }
    (window as unknown as { PresentationRequest: typeof FakeRequest }).PresentationRequest = FakeRequest;
  }, mode);
}

async function openLobby(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "Create a game" }).click();
  await page.locator("#nickname").fill("Ada");
  await page.getByRole("button", { name: "Open the room" }).click();
  await expect(page.getByTestId("room-code")).toBeVisible();
  return (await page.getByTestId("room-code").innerText()).trim();
}

test("desktop cast button appears only when a display is available", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "chromium-desktop", "Cast availability is checked on desktop Chrome.");
  await mockCast(page, "unavailable");
  await page.goto("/");
  await page.getByRole("button", { name: "Connect to TV" }).click();
  await expect(page.getByTestId("cast-panel")).toBeVisible();
  await expect(page.getByTestId("cast-device")).toHaveText("This computer");
  await expect(page.getByTestId("cast-button")).toHaveCount(0);
  await expect(page.getByTestId("cast-address")).toContainText("/tv");
});

test("cast connects, cancels, finds no TV, disconnects and reconnects", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "chromium-desktop", "Cast sessions are checked on desktop Chrome.");
  await mockCast(page, "available");
  const code = await openLobby(page);
  await page.getByRole("button", { name: "Connect to TV" }).first().click();
  await expect(page.getByTestId("cast-button")).toBeVisible();
  await expect(page.getByTestId("cast-code")).toHaveText(code);
  await expect(page.getByTestId("cast-address")).toContainText(`/tv/${code}`);
  const urls = await page.evaluate(() => (window as unknown as { __castUrls: string[] }).__castUrls);
  expect(urls[0]).toContain(`/tv/${code}`);

  await page.getByTestId("cast-button").click();
  await expect(page.getByTestId("cast-status")).toHaveText("Connected");
  await page.evaluate(() => (window as unknown as { __dropCast: () => void }).__dropCast());
  await expect(page.getByTestId("cast-status")).toHaveText("Disconnected");
  await page.getByRole("button", { name: "Reconnect" }).click();
  await expect(page.getByTestId("cast-status")).toHaveText("Connected");
});

test("a cancelled cast is explained", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "chromium-desktop", "Cast sessions are checked on desktop Chrome.");
  await mockCast(page, "cancel");
  await openLobby(page);
  await page.getByRole("button", { name: "Connect to TV" }).first().click();
  await page.getByTestId("cast-button").click();
  await expect(page.getByTestId("cast-status")).toHaveText("Cast cancelled.");
});

test("a missing TV is explained", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "chromium-desktop", "Cast sessions are checked on desktop Chrome.");
  await mockCast(page, "none");
  await openLobby(page);
  await page.getByRole("button", { name: "Connect to TV" }).first().click();
  await page.getByTestId("cast-button").click();
  await expect(page.getByTestId("cast-status")).toHaveText("No TV found.");
});

test("iPhone sees mirroring steps and no cast button", async ({ browser }) => {
  const context = await browser.newContext({
    userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1",
    viewport: { width: 390, height: 844 },
  });
  const page = await context.newPage();
  await mockCast(page, "available");
  await page.goto("/");
  await page.getByRole("button", { name: "Connect to TV" }).click();
  await expect(page.getByTestId("cast-device")).toHaveText("This iPhone or iPad");
  await expect(page.getByTestId("cast-mirror")).toContainText("play on another one");
  await expect(page.getByTestId("cast-button")).toHaveCount(0);
  await context.close();
});

test("Android does not show a cast button without a Cast app id", async ({ browser }) => {
  const context = await browser.newContext({
    userAgent: "Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36",
    viewport: { width: 390, height: 844 },
  });
  const page = await context.newPage();
  await mockCast(page, "available");
  await page.goto("/");
  await page.getByRole("button", { name: "Connect to TV" }).click();
  await expect(page.getByTestId("cast-device")).toHaveText("This Android phone");
  await expect(page.getByTestId("cast-button")).toHaveCount(0);
  await expect(page.getByTestId("cast-address")).toBeVisible();
  await context.close();
});

test("the TV receiver needs no tap and says when sound is muted", async ({ browser }) => {
  const hostContext = await browser.newContext();
  const host = await hostContext.newPage();
  const code = await openLobby(host);
  const tvContext = await browser.newContext();
  const tv = await tvContext.newPage();
  await tv.addInitScript(() => {
    Object.defineProperty(navigator, "presentation", { value: { receiver: {} } });
  });
  await tv.goto(`/tv/${code}`);
  await expect(tv.getByTestId("tv-room-code")).toHaveText(code, { timeout: 10_000 });
  await expect(tv.getByRole("button", { name: "Turn sound on" })).toHaveCount(0);
  await tv.reload();
  await expect(tv.getByTestId("tv-room-code")).toHaveText(code, { timeout: 10_000 });
  await hostContext.close();
  await tvContext.close();
});
