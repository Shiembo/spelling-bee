import { chromium } from "playwright";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const brand = readFileSync(resolve(root, "src/shared/brand.ts"), "utf8");
const name = brand.match(/export const GAME_NAME = "([^"]+)"/)?.[1];
if (!name) throw new Error("GAME_NAME is missing from src/shared/brand.ts");

const fredoka = pathToFileURL(resolve(root, "public/fonts/fredoka.ttf")).href;
const nunito = pathToFileURL(resolve(root, "public/fonts/nunito.ttf")).href;
const letters = Math.max(8, Math.min(11, name.length));
const size = Math.round(Math.min(168, 980 / (letters * 0.62)));

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
await page.setContent(`<!doctype html>
<html>
  <head>
    <style>
      @font-face { font-family: Fredoka; src: url("${fredoka}"); font-weight: 700; }
      @font-face { font-family: Nunito; src: url("${nunito}"); font-weight: 600; }
      html, body { margin: 0; width: 1200px; height: 630px; }
      body {
        display: grid; place-items: center;
        background: linear-gradient(#16324f, #1d6a78 52%, #0e3b45);
        color: #fff8ee; font-family: Nunito, sans-serif;
      }
      main { text-align: center; }
      h1 {
        margin: 0; font-family: Fredoka, sans-serif; font-weight: 700;
        font-size: ${size}px; line-height: 1; color: #ffc53d;
        -webkit-text-stroke: 10px #1a1408; paint-order: stroke fill;
      }
      p { margin: 28px 0 0; font-size: 36px; color: #fff8ee; }
      .honey { width: 420px; height: 14px; margin: 22px auto 0; border-radius: 99px; background: #ffb020; }
    </style>
  </head>
  <body>
    <main>
      <h1>${name.replace(/[&<>"']/g, "")}</h1>
      <div class="honey"></div>
      <p>Family spelling and maths night</p>
    </main>
  </body>
</html>`);
await page.evaluate(() => document.fonts.ready);
await page.screenshot({ path: resolve(root, "public/share.png"), type: "png" });
await browser.close();
console.log(`share image written for ${name}`);
