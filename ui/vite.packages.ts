// What a build ships of npm: the packages whose code ends up in its chunks, written to ui/dist-packages/<name>.json for
// packaging/licenses/licenses.mjs, which lists their licenses. Walking package-lock.json instead would list what a
// package needs elsewhere too, such as tus-js-client's file locking for Node, which never reaches a browser.

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import type { Plugin } from "vite";

const repository = join(dirname(fileURLToPath(import.meta.url)), "..");

export function bundledPackages(name: string): Plugin {
  return {
    name: "gallery-bundled-packages",
    apply: "build",
    generateBundle(_options, bundle) {
      const folders = new Set<string>();
      for (const output of Object.values(bundle)) {
        if (output.type !== "chunk") {
          continue;
        }
        for (const [id, module] of Object.entries(output.modules)) {
          if (module.renderedLength === 0) {
            continue;
          }
          const path = id.replaceAll("\\", "/").split("?")[0]!;
          const at = path.lastIndexOf("/node_modules/");
          if (at === -1) {
            continue;
          }
          const parts = path.slice(at + "/node_modules/".length).split("/");
          const packageName = parts[0]!.startsWith("@") ? `${parts[0]}/${parts[1]}` : parts[0]!;
          folders.add(relative(repository, `${path.slice(0, at)}/node_modules/${packageName}`).replaceAll("\\", "/"));
        }
      }
      const file = join(repository, "ui", "dist-packages", `${name}.json`);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, `${JSON.stringify([...folders].sort(), null, 2)}\n`);
    },
  };
}
