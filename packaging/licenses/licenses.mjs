// Writes LICENSES.txt, which ships beside Gallery.exe: the open-source components the program holds and their licenses
// (docs/installation.md). The Rust crates come from cargo-about (about.toml beside this file: the licenses accepted and
// the target), the npm packages of the UI from package-lock.json and their own license files, and Inter, the UI's font,
// from the license beside it. A component without a license text, or under a license not accepted, fails the list.
//
//   node packaging/licenses/licenses.mjs --version 0.1.0 --output out/LICENSES.txt
//
// Without --output it prints the list.

import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..");

/** The UI's workspace in package-lock.json; its dependencies, not its devDependencies, are bundled into the program. */
const uiWorkspace = "ui";

/** The licenses accepted for npm packages; about.toml holds the Rust crates' list. */
const acceptedNpmLicenses = new Set(["0BSD", "Apache-2.0", "BSD-2-Clause", "BSD-3-Clause", "ISC", "MIT"]);

/** Files the program ships that are under a license of their own. */
const assets = [
  {
    name: "Inter",
    version: "4.1",
    license: "OFL-1.1",
    address: "https://github.com/rsms/inter",
    licenseFile: join(root, "ui", "src", "assets", "fonts", "inter-LICENSE.txt"),
  },
];

const licenseFileName = /^(licen[cs]e|copying|notice)([-._].*)?$/i;
const width = 120;
const rule = "-".repeat(width);

function main() {
  const { values } = parseArgs({ options: { version: { type: "string" }, output: { type: "string" } } });
  const version = values.version ?? JSON.parse(readFileSync(join(root, "app", "tauri.conf.json"), "utf8")).version;
  const text = render(version, rustLicenses(), npmPackages(), assets.map(readAsset));
  if (values.output) {
    // A BOM and CRLF, as Notepad and every Windows editor expect.
    writeFileSync(values.output, "﻿" + text.replaceAll("\r\n", "\n").replaceAll("\n", "\r\n"), "utf8");
    console.log(`Wrote ${values.output}`);
  } else {
    process.stdout.write(text);
  }
}

/** cargo-about's list for app/Cargo.toml: each license text once, with the crates under it. */
function rustLicenses() {
  const output = execFileSync(
    "cargo",
    [
      "about",
      "generate",
      "--format",
      "json",
      "--config",
      join(here, "about.toml"),
      "--manifest-path",
      join(root, "app", "Cargo.toml"),
      // The crates' own files and cargo-about's copy of the SPDX texts, never a web service: the same list every time.
      "--offline",
      "--locked",
      "--fail",
    ],
    { cwd: root, encoding: "utf8", maxBuffer: 256 * 1024 * 1024, stdio: ["ignore", "pipe", "inherit"] },
  );
  const about = JSON.parse(output);
  return about.licenses.map((license) => ({
    name: license.name,
    id: license.id,
    text: license.text,
    usedBy: license.used_by.map((use) => `${use.crate.name} ${use.crate.version}`).sort(compareText),
  }));
}

/** The UI's production dependencies, all the way down, each with its license text. */
function npmPackages() {
  const lock = JSON.parse(readFileSync(join(root, "package-lock.json"), "utf8"));
  const packages = lock.packages;
  const workspace = packages[uiWorkspace];
  if (!workspace) throw new Error(`package-lock.json has no workspace ${uiWorkspace}`);

  const found = new Map();
  const pending = Object.keys(workspace.dependencies ?? {}).map((name) => ({ name, from: uiWorkspace }));
  while (pending.length > 0) {
    const { name, from } = pending.pop();
    const path = resolve(packages, name, from);
    if (path === undefined) throw new Error(`${name}, which ${from || "the workspace"} needs, is not in package-lock.json`);
    if (found.has(path)) continue;
    const entry = packages[path];
    found.set(path, entry);
    for (const dependency of Object.keys({ ...entry.dependencies, ...entry.optionalDependencies })) {
      // An optional dependency for another platform is not installed, and not shipped.
      if (entry.optionalDependencies?.[dependency] !== undefined && resolve(packages, dependency, path) === undefined) continue;
      pending.push({ name: dependency, from: path });
    }
  }

  return [...found.entries()]
    .map(([path, entry]) => {
      const name = path.slice(path.lastIndexOf("node_modules/") + "node_modules/".length);
      const license = entry.license ?? "";
      if (!accepts(license)) throw new Error(`${name} ${entry.version} is under ${license || "no license"}, which is not accepted`);
      const folder = join(root, path);
      const files = existsSync(folder) ? readdirSync(folder).filter((file) => licenseFileName.test(file)).sort() : [];
      if (files.length === 0) throw new Error(`${name} ${entry.version} has no license file in ${folder}`);
      const text = files.map((file) => readFileSync(join(folder, file), "utf8").trim()).join("\n\n");
      return { name, version: entry.version, license, text };
    })
    .sort((a, b) => compareText(a.name, b.name));
}

/** Where Node finds a package that the one at `from` asks for: its own node_modules, then each one above it. */
function resolve(packages, name, from) {
  let base = from;
  for (;;) {
    const path = base ? `${base}/node_modules/${name}` : `node_modules/${name}`;
    if (packages[path] !== undefined && !packages[path].link) return path;
    if (packages[path]?.link) return packages[path].resolved;
    if (!base) return undefined;
    const parent = base.lastIndexOf("/node_modules/");
    base = parent === -1 ? "" : base.slice(0, parent);
  }
}

/** Whether an SPDX expression is satisfied by the accepted licenses: one of an OR, all of an AND. */
function accepts(expression) {
  const terms = expression.replaceAll("(", " ").replaceAll(")", " ").trim();
  if (terms.length === 0) return false;
  return terms.split(/\s+OR\s+/).some((alternative) => alternative.split(/\s+AND\s+/).every((id) => acceptedNpmLicenses.has(id.trim())));
}

function readAsset(asset) {
  return { ...asset, text: readFileSync(asset.licenseFile, "utf8").trim() };
}

function render(version, rust, npm, files) {
  const lines = [];
  const heading = (title) => lines.push("", title, "=".repeat(title.length), "");
  lines.push(`Gallery ${version}: the open-source components it ships, and their licenses`);
  lines.push("");
  lines.push(...wrap("Gallery.exe holds the open-source components listed here: the Rust crates of the program, the npm packages of its window and the font it writes with. Each license names the components it covers, and its text follows."));

  heading("Rust crates");
  for (const license of rust) {
    lines.push(rule, `${license.name} (${license.id})`, ...wrap(`Used by: ${license.usedBy.join(", ")}`), rule, "", license.text.trim(), "");
  }

  heading("npm packages");
  for (const item of npm) {
    lines.push(rule, `${item.name} ${item.version} (${item.license})`, rule, "", item.text, "");
  }

  heading("Fonts");
  for (const file of files) {
    lines.push(rule, `${file.name} ${file.version} (${file.license}), ${file.address}`, rule, "", file.text, "");
  }
  return lines.join("\n").replaceAll(/[ \t]+$/gm, "") + "\n";
}

/** Breaks a paragraph into lines of at most `width` characters, at spaces. */
function wrap(text) {
  const lines = [];
  let line = "";
  for (const word of text.split(/\s+/)) {
    if (line.length > 0 && line.length + 1 + word.length > width) {
      lines.push(line);
      line = word;
    } else {
      line = line.length > 0 ? `${line} ${word}` : word;
    }
  }
  if (line.length > 0) lines.push(line);
  return lines;
}

function compareText(a, b) {
  return a.localeCompare(b, "en");
}

main();
