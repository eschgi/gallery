import react from "@vitejs/plugin-react";
import { defineConfig, type ProxyOptions } from "vite";
import { bundledPackages } from "./vite.packages.ts";

// The phone's page (src/phone), a page of its own: Shoebox's receiving server hands it to the phone's browser from
// dist/phone, which the app has built in. Its development server (27322, docs/architecture.md, Ports) passes /api and
// /tus on to a development build of Shoebox receiving on 27331, as if the page came from there.
const RECEIVING = "http://127.0.0.1:27331";
const passOn: ProxyOptions = { target: RECEIVING, changeOrigin: true, headers: { origin: RECEIVING } };

export default defineConfig({
  root: "phone",
  base: "/",
  publicDir: false,
  plugins: [react(), bundledPackages("phone")],
  clearScreen: false,
  build: {
    outDir: "../dist/phone",
    emptyOutDir: true,
    // Safari of iOS 15 and the Chrome of a few years back.
    target: ["es2020", "safari15", "chrome100"],
  },
  server: { port: 27322, strictPort: true, host: true, proxy: { "/api": passOn, "/tus": passOn } },
});
