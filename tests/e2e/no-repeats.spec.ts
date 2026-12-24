import { expect, test } from "@playwright/test";

test("a phone stores a word only after the reveal, and a later room can send that history", async ({ page }) => {
  const sent: string[] = [];
  page.on("websocket", (socket) => {
    socket.on("framesent", (frame) => sent.push(String(frame.payload)));
    socket.on("framereceived", (frame) => sent.push(`in:${String(frame.payload)}`));
  });

  await page.goto("/");
  await page.getByRole("button", { name: "Create a game" }).click();
  await page.locator("#nickname").fill("Ada");
  await page.getByRole("button", { name: "3", exact: true }).click();
  await page.getByRole("button", { name: "Open the room" }).click();
  await expect(page.getByTestId("room-code")).toBeVisible();
  await page.getByRole("button", { name: /ready/i }).click();
  await expect(page.locator("#answer")).toBeEnabled({ timeout: 20_000 });

  const before = await page.evaluate(() => localStorage.getItem("whizzlebee.history") ?? localStorage.getItem("hearthbee.history"));
  expect(before).toBeNull();
  const during = sent.filter((item) => item.startsWith("in:")).join("\n");
  expect(during).not.toMatch(/"wordId"\s*:/);

  await page.locator("#answer").fill("guess");
  await page.getByRole("button", { name: "Submit" }).click();
  await expect(page.getByTestId("reveal-word")).toBeVisible({ timeout: 15_000 });
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem("whizzlebee.history") || localStorage.getItem("hearthbee.history") || "null") as { words: string[] } | null);
  expect(stored?.words.length).toBe(1);

  await page.getByRole("button", { name: "Leave" }).click();
  await page.getByRole("button", { name: "Create a game" }).click();
  await page.locator("#nickname").fill("Ada");
  await page.getByRole("button", { name: "Open the room" }).click();
  await expect(page.getByTestId("room-code")).toBeVisible();
  const creates = sent.filter((item) => item.includes("\"type\":\"create\"") && item.includes("history"));
  expect(creates.length).toBeGreaterThan(1);
  expect(creates.at(-1)).toContain(stored!.words[0]!);
});

test("remembered questions saved under the old name are still sent", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("hearthbee.history", JSON.stringify({ words: ["legacy-word"], maths: [] }));
  });
  const sent: string[] = [];
  page.on("websocket", (socket) => {
    socket.on("framesent", (frame) => sent.push(String(frame.payload)));
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Create a game" }).click();
  await page.locator("#nickname").fill("Ada");
  await page.getByRole("button", { name: "Open the room" }).click();
  await expect(page.getByTestId("room-code")).toBeVisible();
  expect(sent.some((item) => item.includes("legacy-word"))).toBe(true);
});

test("malformed history does not stop a room opening", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("hearthbee.history", "{not json");
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Create a game" }).click();
  await page.locator("#nickname").fill("Bea");
  await page.getByRole("button", { name: "Open the room" }).click();
  await expect(page.getByTestId("room-code")).toBeVisible();
});
