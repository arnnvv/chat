import solid from "@solidjs/vite-plugin";
import { defineConfig } from "vite";

export default defineConfig({
  envDir: "../..",
  resolve: { tsconfigPaths: true },
  plugins: [solid()],
  css: { transformer: "lightningcss" },
  server: { port: 5173, strictPort: true },
  build: {
    target: "es2023",
    cssTarget: ["chrome111", "safari16.4", "firefox128"],
    // Inlined assets and the preload polyfill would need a looser CSP.
    assetsInlineLimit: 0,
    modulePreload: { polyfill: false },
  },
});
