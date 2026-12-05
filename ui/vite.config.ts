import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";
import { bundledPackages } from "./vite.packages.ts";

// The dev server's port is Shoebox's own (docs/architecture.md), never a tool's default. In mock mode the UI runs in a
// browser on a made-up library, and dev/public serves its photos; they never reach the app's build.
export default defineConfig(({ mode }) => ({
  plugins: [react(), bundledPackages("app")],
  clearScreen: false,
  publicDir: mode === "mock" ? "dev/public" : "public",
  server: { port: 27320, strictPort: true, host: "localhost" },
  preview: { port: 27321, strictPort: true, host: "localhost" },
  build: { target: "es2022", chunkSizeWarningLimit: 1500 },
  test: {
    environment: "jsdom",
    setupFiles: ["./vitest.setup.ts"],
    css: false,
  },
}));
