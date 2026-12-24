import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import { GAME_NAME, gameDescription } from "./src/shared/brand.ts";

const root = dirname(fileURLToPath(import.meta.url));

function brandHtml(html: string): string {
  return html.replaceAll("%GAME_NAME%", GAME_NAME).replaceAll("%GAME_DESCRIPTION%", gameDescription());
}

export default defineConfig({
  plugins: [
    {
      name: "game-brand",
      transformIndexHtml: brandHtml,
      generateBundle() {
        this.emitFile({
          type: "asset",
          fileName: "manifest.webmanifest",
          source: JSON.stringify({
            name: GAME_NAME,
            short_name: GAME_NAME,
            description: gameDescription(),
            start_url: "/",
            display: "standalone",
            background_color: "#1d6a78",
            theme_color: "#1d6a78",
            icons: [{ src: "/favicon.svg", sizes: "any", type: "image/svg+xml" }],
          }),
        });
      },
    },
  ],
  root: ".",
  publicDir: "public",
  build: {
    outDir: "dist/client",
    emptyOutDir: true,
    assetsInlineLimit: 0,
    rollupOptions: {
      input: {
        main: resolve(root, "index.html"),
        tv: resolve(root, "tv.html"),
      },
    },
  },
  server: {
    port: 5173,
    proxy: {
      "/ws": { target: "ws://127.0.0.1:3000", ws: true },
      "/healthz": "http://127.0.0.1:3000",
      "/audio": "http://127.0.0.1:3000",
    },
  },
});
