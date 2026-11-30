import solid from "@solidjs/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";

export default defineConfig({
  envDir: "../..",
  resolve: { tsconfigPaths: true },
  plugins: [solid(), tailwindcss()],
  server: { port: 5173, strictPort: true },
  build: {
    target: "es2023",
    // Inlined assets and the preload polyfill would need a looser CSP.
    assetsInlineLimit: 0,
    modulePreload: { polyfill: false },
  },
});
