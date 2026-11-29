// What *Move to…* tells once it is done (the selection bar of the timeline and the albums).

import type { MoveReport } from "../api/types";
import type { Dictionary } from "../i18n/en";

/** What *Move to…* tells: how many moved where, how many were there already or could not move, and, moved out of the
 * library, that Gallery no longer shows them. */
export function moveMessage(t: Dictionary, report: MoveReport): string {
  if (report.moved === 0) {
    return report.failed > 0 ? t.moveFailed(report.failed) : t.alreadyIn(report.destination);
  }
  const parts = [t.moved(report.moved, report.destination)];
  if (report.alreadyThere > 0) {
    parts.push(t.movedAlreadyThere(report.alreadyThere));
  }
  if (report.failed > 0) {
    parts.push(t.moveFailed(report.failed));
  }
  const message = parts.join(" · ");
  return report.inLibrary ? message : `${message}. ${t.movedOutside(report.moved)}`;
}
