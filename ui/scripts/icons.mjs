#!/usr/bin/env node
// Draws the app's icon files from its two drawings in app/icons: icon.svg for every size from 48 px up, and
// icon-small.svg, with fewer details and bolder shapes, for 16, 24 and 32 px (the taskbar, the title bar, the
// notification area). Writes 32x32.png, 64x64.png, 128x128.png, 128x128@2x.png and icon.png (512 px) for Tauri and
// Linux, icon.ico (16, 24, 32, 48, 64 and 256 px) for Windows and icon.icns for macOS:
//
//     node scripts/icons.mjs
//
// Needs Playwright with Chromium, which it loads the CommonJS way so that a global installation is found, as
// screenshots.mjs does.

import { readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const iconDirectory = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../app/icons");
const SMALL_UP_TO = 32;

const full = await readFile(path.join(iconDirectory, "icon.svg"), "utf8");
const small = await readFile(path.join(iconDirectory, "icon-small.svg"), "utf8");

const browser = await chromium.launch();
const page = await browser.newPage();

/** The drawing for this size as a PNG with a transparent ground. */
async function png(size) {
  const svg = size <= SMALL_UP_TO ? small : full;
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(
    `<style>html,body{margin:0;background:transparent}</style>` +
      `<img src="data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}" width="${size}" height="${size}" style="display:block">`,
  );
  return page.screenshot({ omitBackground: true, type: "png" });
}

const sizes = [16, 24, 32, 48, 64, 128, 256, 512, 1024];
const images = new Map();
for (const size of sizes) {
  images.set(size, await png(size));
}
await browser.close();

const files = { "32x32.png": 32, "64x64.png": 64, "128x128.png": 128, "128x128@2x.png": 256, "icon.png": 512 };
for (const [name, size] of Object.entries(files)) {
  await writeFile(path.join(iconDirectory, name), images.get(size));
}

// Windows: an ICO holding PNGs, one for each size.
const icoSizes = [16, 24, 32, 48, 64, 256];
const header = Buffer.alloc(6 + 16 * icoSizes.length);
header.writeUInt16LE(0, 0);
header.writeUInt16LE(1, 2);
header.writeUInt16LE(icoSizes.length, 4);
let offset = header.length;
icoSizes.forEach((size, index) => {
  const data = images.get(size);
  const entry = 6 + 16 * index;
  header.writeUInt8(size === 256 ? 0 : size, entry);
  header.writeUInt8(size === 256 ? 0 : size, entry + 1);
  header.writeUInt8(0, entry + 2);
  header.writeUInt8(0, entry + 3);
  header.writeUInt16LE(1, entry + 4);
  header.writeUInt16LE(32, entry + 6);
  header.writeUInt32LE(data.length, entry + 8);
  header.writeUInt32LE(offset, entry + 12);
  offset += data.length;
});
await writeFile(path.join(iconDirectory, "icon.ico"), Buffer.concat([header, ...icoSizes.map((size) => images.get(size))]));

// macOS: an ICNS holding PNGs, 128, 256, 512 and 1024 px.
const icnsTypes = [
  ["ic07", 128],
  ["ic08", 256],
  ["ic09", 512],
  ["ic10", 1024],
];
const chunks = icnsTypes.map(([type, size]) => {
  const data = images.get(size);
  const chunk = Buffer.alloc(8);
  chunk.write(type, 0, "ascii");
  chunk.writeUInt32BE(8 + data.length, 4);
  return Buffer.concat([chunk, data]);
});
const total = 8 + chunks.reduce((sum, chunk) => sum + chunk.length, 0);
const icnsHeader = Buffer.alloc(8);
icnsHeader.write("icns", 0, "ascii");
icnsHeader.writeUInt32BE(total, 4);
await writeFile(path.join(iconDirectory, "icon.icns"), Buffer.concat([icnsHeader, ...chunks]));

console.log(`Wrote the icon files to ${iconDirectory}`);
