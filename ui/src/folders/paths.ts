// Copy path (Ctrl+Shift+C): the paths of what is chosen, one a line, on the clipboard.

import type { Dictionary } from "../i18n/en";
import type { Toast } from "../state/app";

/** A file's path from its folder's, written the folder's way. */
export function pathIn(folderPath: string, name: string): string {
  const separator = folderPath.includes("\\") ? "\\" : "/";
  return folderPath.endsWith(separator) ? `${folderPath}${name}` : `${folderPath}${separator}${name}`;
}

/** Puts paths on the clipboard, one a line, and says so. */
export function copyPaths(paths: readonly string[], t: Dictionary, show: (toast: Toast) => void): void {
  if (paths.length === 0) {
    return;
  }
  const clipboard = typeof navigator === "undefined" ? undefined : navigator.clipboard;
  const failed = () => show({ message: t.pathsNotCopied, tone: "error" });
  if (!clipboard) {
    failed();
    return;
  }
  clipboard.writeText(paths.join("\r\n")).then(() => show({ message: t.pathsCopied(paths.length) }), failed);
}
