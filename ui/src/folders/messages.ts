// What Copy to…, Move to… and Move to the Recycle Bin tell once they are done: what went where, in the words of what
// was asked (`2 items and 1 file`) when all of it went, else how many of how many, and what did not.

import type { CopyReport, MoveReport } from "../api/types";
import type { Dictionary } from "../i18n/en";

/** How many items, files and folders were asked for. */
export interface Asked {
  items: number;
  files: number;
  folders: number;
}

const totalOf = (asked: Asked) => asked.items + asked.files + asked.folders;

export function copyMessage(t: Dictionary, report: CopyReport, asked: Asked): string {
  const total = totalOf(asked);
  if (report.copied === 0) {
    return t.copyFailed(Math.max(report.failed, total));
  }
  const done =
    report.copied === total
      ? t.copiedWhat(report.destination, asked.items, asked.files, asked.folders)
      : t.copiedOf(report.copied, total, report.destination);
  return report.failed > 0 ? `${done} · ${t.copyFailed(report.failed)}` : done;
}

/** Also what was in that folder already, and, moved out of the library, that Gallery no longer shows it. */
export function moveMessage(t: Dictionary, report: MoveReport, asked: Asked): string {
  if (report.moved === 0) {
    return report.failed > 0 ? t.moveFailed(report.failed) : t.alreadyIn(report.destination);
  }
  const total = totalOf(asked);
  const parts = [
    report.moved === total
      ? t.movedWhat(report.destination, asked.items, asked.files, asked.folders)
      : t.movedOf(report.moved, total, report.destination),
  ];
  if (report.alreadyThere > 0) {
    parts.push(t.movedAlreadyThere(report.alreadyThere));
  }
  if (report.failed > 0) {
    parts.push(t.moveFailed(report.failed));
  }
  const message = parts.join(" · ");
  return report.inLibrary ? message : `${message}. ${t.movedOutside(report.moved)}`;
}

export function recycleMessage(t: Dictionary, done: number, asked: Asked): string {
  const total = totalOf(asked);
  return done === total ? t.recycledWhat(asked.items, asked.files, asked.folders) : t.recycledOf(done, total);
}
