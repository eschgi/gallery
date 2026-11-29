import { describe, expect, it } from "vitest";
import type { MoveReport } from "../api/types";
import { createI18n } from "../i18n/i18n";
import { moveMessage } from "./moveMessage";

const report = (changes: Partial<MoveReport>): MoveReport => ({
  moved: 0,
  failed: 0,
  alreadyThere: 0,
  inLibrary: true,
  destination: "D:\\Photos\\Sorted",
  ...changes,
});
const en = createI18n("en", "").t;

describe("what Move to… tells", () => {
  it("says how many moved where, and what did not", () => {
    expect(moveMessage(en, report({ moved: 3 }))).toBe("Moved 3 items to D:\\Photos\\Sorted");
    expect(moveMessage(en, report({ moved: 1, alreadyThere: 2, failed: 1 }))).toBe(
      "Moved 1 item to D:\\Photos\\Sorted · 2 already there · 1 could not be moved",
    );
    expect(moveMessage(en, report({ alreadyThere: 2 }))).toBe("Already in D:\\Photos\\Sorted");
    expect(moveMessage(en, report({ failed: 2 }))).toBe("2 could not be moved");
  });

  it("says when the folder is outside the library, in every language", () => {
    const outside = report({ moved: 1, inLibrary: false, destination: "E:\\Archive" });
    expect(moveMessage(en, outside)).toBe(
      "Moved 1 item to E:\\Archive. That folder is not in the library, so Gallery no longer shows it.",
    );
    expect(moveMessage(createI18n("de", "").t, outside)).toBe(
      "1 Element nach E:\\Archive verschoben. Der Ordner gehört nicht zur Bibliothek, darum zeigt Gallery es nicht mehr.",
    );
    expect(moveMessage(createI18n("it", "").t, { ...outside, moved: 2 })).toBe(
      "2 elementi spostati in E:\\Archive. La cartella non fa parte della raccolta, quindi Gallery non li mostra più.",
    );
  });
});
