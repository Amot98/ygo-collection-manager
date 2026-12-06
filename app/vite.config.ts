import { fileURLToPath, URL } from "node:url";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vitest/config";

// Two builds of the same front:
//  * default mode — the desktop build, served to the Tauri window, talking to the Rust core;
//  * `web` mode   — the same screens on the simulated core (src/api/fake), in any browser:
//                   the fast loop for UI work and what Playwright tests.
export default defineConfig(({ mode }) => ({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  define: {
    __FAKE_CORE__: JSON.stringify(mode === "web" || mode === "test"),
  },
  clearScreen: false,
  server: { port: 5173, strictPort: true, fs: { allow: [".."] } },
  envPrefix: ["VITE_", "TAURI_ENV_"],
  build: { target: "es2022", sourcemap: mode !== "production" },
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./vitest.setup.ts"],
    include: ["src/**/*.test.{ts,tsx}"],
    css: false,
    // The on-disk module cache once served a stale setup file: jest-dom matchers vanished from
    // every test until it was deleted. A cold start costs a second; a false failure costs more.
    fsModuleCache: false,
  },
}));
