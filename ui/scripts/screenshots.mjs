#!/usr/bin/env node
// Captures the key screens on the mock backend for review (the timeline, a day selected, the viewer, a slideshow,
// Albums, Settings and the first start), in English and the timeline in German and Italian, where longer words find a
// button too narrow:
//
//     node scripts/screenshots.mjs <folder>
//
// Uses the mock dev server on http://localhost:27320 when it runs (npm run dev:mock), else starts one and stops it at
// the end. Needs Playwright with Chromium, which it loads the CommonJS way so that a global installation is found.

import { spawn } from "node:child_process";
import { mkdir } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const uiDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outDirectory = path.resolve(process.argv[2] ?? "screenshots");
const base = process.env.GALLERY_UI_URL ?? "http://localhost:27320/";

async function reachable(url) {
  try {
    const response = await fetch(url);
    return response.ok;
  } catch {
    return false;
  }
}

async function startServer() {
  if (await reachable(base)) {
    return null;
  }
  const vitePackage = require.resolve("vite/package.json", { paths: [uiDirectory] });
  const vite = path.join(path.dirname(vitePackage), require(vitePackage).bin.vite);
  const server = spawn(process.execPath, [vite, "--mode", "mock"], { cwd: uiDirectory, stdio: "ignore" });
  for (let attempt = 0; attempt < 150; attempt += 1) {
    if (await reachable(base)) {
      return server;
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  server.kill();
  throw new Error(`The mock dev server did not answer at ${base}`);
}

/** Waits until the fonts are in and every image on the screen has loaded. */
async function settled(page) {
  await page.evaluate(() => document.fonts.ready);
  await page.waitForFunction(() => [...document.images].every((image) => image.complete), undefined, { timeout: 15000 });
  await page.waitForTimeout(250);
}

async function capture(page, name) {
  await settled(page);
  const file = path.join(outDirectory, `${name}.png`);
  await page.screenshot({ path: file });
  console.log(file);
}

async function openTimeline(page, query) {
  await page.goto(`${base}?tick=0${query}`);
  await page.waitForSelector(".tile img");
}

async function main() {
  await mkdir(outDirectory, { recursive: true });
  const server = await startServer();
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => {
      if (message.type() === "error") {
        errors.push(message.text());
      }
    });

    await openTimeline(page, "");
    await capture(page, "timeline");

    await page.locator(".daycheck").first().click();
    await page.locator(".page-header-selecting .btn-primary").click();
    await page.waitForSelector(".picker-popover");
    await capture(page, "selected-day");
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");

    await page.locator(".tile-open").nth(3).click();
    await page.waitForSelector(".viewer .details-sections");
    await page.waitForSelector(".viewer-original[data-loaded]");
    await capture(page, "viewer");

    // A slideshow from the item shown, with its controls up as the mouse moves; Esc gives the viewer back.
    await page.locator('.viewer-actions button[aria-label="Slideshow"]').click();
    await page.waitForSelector(".slideshow .slide[data-ready]");
    await page.mouse.move(720, 450);
    await page.mouse.move(730, 460);
    await capture(page, "slideshow");
    await page.keyboard.press("Escape");
    await page.waitForSelector(".viewer");
    await page.keyboard.press("Escape");

    await page.locator(".nav-row").nth(1).click();
    await page.waitForSelector(".album-card img");
    await capture(page, "albums");

    await page.locator(".nav-row").last().click();
    await page.waitForSelector(".settings-card .folder-row");
    await capture(page, "settings");

    await page.goto(`${base}?tick=0&firstRun=1`);
    await page.waitForFunction(() => document.querySelectorAll(".start-folder-files").length >= 3);
    await capture(page, "first-start");

    for (const language of ["de", "it"]) {
      await openTimeline(page, `&lang=${language}`);
      await capture(page, `timeline-${language}`);
    }

    await openTimeline(page, "&lang=de");
    await page.locator(".daycheck").first().click();
    await capture(page, "selected-day-de");

    if (errors.length > 0) {
      console.error(`The page reported errors:\n${errors.join("\n")}`);
      process.exitCode = 1;
    }
  } finally {
    await browser.close();
    server?.kill();
  }
}

await main();
