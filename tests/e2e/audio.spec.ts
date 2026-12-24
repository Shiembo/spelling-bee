import { expect, test, type Page } from "@playwright/test";

const COLOUR_WORD = "3f9188a4e6566addadc6";
const COLOUR_SLOW = "9a08bec2144479f76c2a";
const COLOUR_SENTENCE = "d28922950901e8e9a185";
const TEST_CLIP = "585abf303a23b082b322";

test.use({
  launchOptions: {
    ignoreDefaultArgs: ["--autoplay-policy=no-user-gesture-required"],
  },
});

test.beforeEach(({}, testInfo) => {
  test.skip(
    testInfo.project.name !== "chromium-mobile" && testInfo.project.name !== "webkit-mobile",
    "Phone audio checks run on the Pixel and iPhone profiles.",
  );
});

async function createGame(page: Page, nickname: string) {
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

async function speechState(page: Page) {
  return page.evaluate(() => {
    const el = document.querySelector("#hearthbee-speech");
    if (!(el instanceof HTMLAudioElement)) return null;
    return { t: el.currentTime, paused: el.paused, src: el.currentSrc || el.src };
  });
}

async function expectClipAdvances(page: Page, filePart: string) {
  const started = Date.now();
  let sawReset = false;
  let first = 0;
  while (Date.now() - started < 8_000) {
    const state = await speechState(page);
    if (state?.src.includes(filePart) && !state.paused) {
      if (state.t < 0.25) {
        sawReset = true;
        first = state.t;
      } else if (sawReset && state.t > first + 0.04) {
        return;
      }
    }
    await page.waitForTimeout(40);
  }
  throw new Error(`clip ${filePart} did not advance: ${JSON.stringify(await speechState(page))}`);
}

async function waitForSpeechIdle(page: Page) {
  await expect.poll(async () => {
    const state = await speechState(page);
    const playing = await page.getByTestId("playing").count();
    return Boolean(state?.paused) && playing === 0;
  }, { timeout: 15_000 }).toBeTruthy();
}

test("automatic word, replay, slower, and sentence advance currentTime", async ({ page }) => {
  await createGame(page, "Ada");
  await page.getByRole("button", { name: /ready/i }).click();
  await expect(page.getByRole("button", { name: "Replay word" })).toBeVisible({ timeout: 15_000 });
  await expectClipAdvances(page, COLOUR_WORD);
  await expect(page.getByTestId("playing")).toHaveText("Playing...");
  await waitForSpeechIdle(page);

  await page.getByRole("button", { name: "Replay word" }).click();
  await expectClipAdvances(page, COLOUR_WORD);
  await waitForSpeechIdle(page);

  await page.getByRole("button", { name: "Slower" }).click();
  await expectClipAdvances(page, COLOUR_SLOW);
  await waitForSpeechIdle(page);

  await page.getByRole("button", { name: "Replay sentence" }).click();
  await expectClipAdvances(page, COLOUR_SENTENCE);
});

test("lobby Test sound plays a held-out clip", async ({ page }) => {
  await createGame(page, "Tess");
  await page.getByRole("button", { name: "Test sound" }).click();
  await expectClipAdvances(page, TEST_CLIP);
  await expect(page.locator("body")).not.toContainText(/narwhal/i);
});

test("one touch tap after a refresh plays even when pointerdown cannot start audio", async ({ page }) => {
  await page.addInitScript(() => {
    let activating = false;
    let unlockedOnce = false;
    const enter = () => {
      activating = true;
    };
    const leave = () => {
      activating = false;
    };
    for (const type of ["click", "touchend", "pointerup"]) {
      window.addEventListener(type, enter, true);
      window.addEventListener(type, leave, false);
    }
    const original = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () {
      if (!unlockedOnce && !activating) {
        return Promise.reject(new DOMException("The request is not allowed by the user agent.", "NotAllowedError"));
      }
      const started = original.apply(this);
      return Promise.resolve(started).then(() => {
        unlockedOnce = true;
      });
    };
  });
  await createGame(page, "Ivy");
  await page.getByRole("button", { name: /ready/i }).click();
  await expect(page.locator("#answer")).toBeVisible({ timeout: 15_000 });
  await page.reload();
  await expect(page.getByRole("button", { name: "Replay word" })).toBeVisible({ timeout: 15_000 });
  await waitForSpeechIdle(page);
  const tapHear = page.getByRole("button", { name: "Tap to hear the word" });
  if (await tapHear.count()) await tapHear.tap();
  else await page.getByRole("button", { name: "Replay word" }).tap();
  await expectClipAdvances(page, COLOUR_WORD);
  await expect(page.getByText("Turn up the volume and turn off silent mode")).toHaveCount(0);
});

test("one tap after a refresh mid-round starts speech", async ({ page }) => {
  await createGame(page, "Rae");
  await page.getByRole("button", { name: /ready/i }).click();
  await expect(page.locator("#answer")).toBeVisible({ timeout: 15_000 });
  await page.reload();
  await expect(page.getByRole("button", { name: "Replay word" })).toBeVisible({ timeout: 15_000 });
  await waitForSpeechIdle(page);
  const tapHear = page.getByRole("button", { name: "Tap to hear the word" });
  if (await tapHear.count()) await tapHear.click();
  else await page.getByRole("button", { name: "Replay word" }).click();
  await expectClipAdvances(page, COLOUR_WORD);
});

test("speech still starts when AudioContext.resume never resolves", async ({ page }) => {
  await page.addInitScript(() => {
    const hang = () => new Promise(() => {});
    if (window.AudioContext) window.AudioContext.prototype.resume = hang;
    const webkit = (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (webkit) webkit.prototype.resume = hang;
  });
  await createGame(page, "Nia");
  await page.getByRole("button", { name: "Test sound" }).click();
  await expectClipAdvances(page, TEST_CLIP);
  await page.getByRole("button", { name: /ready/i }).click();
  await expect(page.getByRole("button", { name: "Replay word" })).toBeVisible({ timeout: 15_000 });
  await waitForSpeechIdle(page);
  await page.getByRole("button", { name: "Replay word" }).click();
  await expectClipAdvances(page, COLOUR_WORD);
});

test("a hear tap still plays if the round re-renders mid-tap", async ({ browser }) => {
  const hostContext = await browser.newContext();
  const guestContext = await browser.newContext();
  const host = await hostContext.newPage();
  const guest = await guestContext.newPage();
  const code = await createGame(host, "Hosta");
  await joinGame(guest, code, "Guesta");
  await host.getByRole("button", { name: /ready/i }).click();
  await guest.getByRole("button", { name: /ready/i }).click();
  await expect(host.getByRole("button", { name: "Replay word" })).toBeVisible({ timeout: 15_000 });
  await waitForSpeechIdle(host);
  await expect(guest.locator("#answer")).toBeEnabled({ timeout: 20_000 });

  const button = host.getByRole("button", { name: "Replay word" });
  const box = await button.boundingBox();
  expect(box).toBeTruthy();
  await host.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
  await host.mouse.down();
  await guest.locator("#answer").fill("guess");
  await guest.getByRole("button", { name: "Submit" }).click();
  await expect(host.getByText(/Guesta/)).toBeVisible();
  await host.mouse.up();
  await expectClipAdvances(host, COLOUR_WORD);
  await hostContext.close();
  await guestContext.close();
});

test("two phones start the word together and effects wait for speech", async ({ browser }) => {
  const a = await browser.newContext();
  const b = await browser.newContext();
  const host = await a.newPage();
  const guest = await b.newPage();
  await host.addInitScript(() => {
    (window as unknown as { __osc: number[] }).__osc = [];
    const wrap = (proto: typeof AudioContext.prototype) => {
      const original = proto.createOscillator;
      proto.createOscillator = function () {
        const osc = original.call(this);
        const start = osc.start.bind(osc);
        osc.start = ((...args: Parameters<OscillatorNode["start"]>) => {
          (window as unknown as { __osc: number[] }).__osc.push(performance.now());
          return start(...args);
        }) as OscillatorNode["start"];
        return osc;
      };
    };
    if (window.AudioContext) wrap(AudioContext.prototype);
  });
  const code = await createGame(host, "Hosta");
  await joinGame(guest, code, "Guesta");
  await host.getByRole("button", { name: /ready/i }).click();
  await guest.getByRole("button", { name: /ready/i }).click();
  await expect(host.getByRole("button", { name: "Replay word" })).toBeVisible({ timeout: 15_000 });
  await expect(guest.getByRole("button", { name: "Replay word" })).toBeVisible({ timeout: 15_000 });

  const started = Date.now();
  let hostAt = 0;
  let guestAt = 0;
  while ((!hostAt || !guestAt) && Date.now() - started < 8_000) {
    const hostSpeech = await speechState(host);
    const guestSpeech = await speechState(guest);
    if (!hostAt && hostSpeech?.src.includes(COLOUR_WORD) && hostSpeech.t > 0.02) hostAt = Date.now();
    if (!guestAt && guestSpeech?.src.includes(COLOUR_WORD) && guestSpeech.t > 0.02) guestAt = Date.now();
    await host.waitForTimeout(30);
  }
  expect(hostAt).toBeGreaterThan(0);
  expect(guestAt).toBeGreaterThan(0);
  expect(Math.abs(hostAt - guestAt)).toBeLessThan(500);

  const during = await host.evaluate(async () => {
    const el = document.querySelector("#hearthbee-speech");
    const osc = (window as unknown as { __osc: number[] }).__osc;
    const before = osc.length;
    const started = performance.now();
    while (el instanceof HTMLAudioElement && !el.paused && performance.now() - started < 2500) {
      await new Promise((resolve) => setTimeout(resolve, 40));
    }
    return { added: osc.length - before, paused: el instanceof HTMLAudioElement ? el.paused : true };
  });
  expect(during.added).toBe(0);

  await a.close();
  await b.close();
});
