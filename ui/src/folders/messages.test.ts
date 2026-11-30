import { describe, expect, it } from "vitest";
import type { MoveReport } from "../api/types";
import { createI18n } from "../i18n/i18n";
import { copyMessage, moveMessage, recycleMessage } from "./messages";

const report = (changes: Partial<MoveReport>): MoveReport => ({
  moved: 0,
  failed: 0,
  alreadyThere: 0,
  inLibrary: true,
  destination: "D:\\Photos\\Sorted",
  ...changes,
});
const en = createI18n("en", "").t;
const items = (count: number) => ({ items: count, files: 0, folders: 0 });

describe("what Move to… tells", () => {
  it("says what moved where, and what did not", () => {
    expect(moveMessage(en, report({ moved: 3 }), items(3))).toBe("Moved 3 items to D:\\Photos\\Sorted");
    expect(moveMessage(en, report({ moved: 1, alreadyThere: 2, failed: 1 }), items(4))).toBe(
      "Moved 1 of 4 to D:\\Photos\\Sorted · 2 already there · 1 could not be moved",
    );
    expect(moveMessage(en, report({ alreadyThere: 2 }), items(2))).toBe("Already in D:\\Photos\\Sorted");
    expect(moveMessage(en, report({ failed: 2 }), items(2))).toBe("2 could not be moved");
  });

  it("names items, files and folders as they were asked for", () => {
    expect(moveMessage(en, report({ moved: 4 }), { items: 2, files: 1, folders: 1 })).toBe(
      "Moved 2 items, 1 file and 1 folder to D:\\Photos\\Sorted",
    );
  });

  it("says when the folder is outside the library, in every language", () => {
    const outside = report({ moved: 1, inLibrary: false, destination: "E:\\Archive" });
    expect(moveMessage(en, outside, items(1))).toBe(
      "Moved 1 item to E:\\Archive. That folder is not in the library, so Gallery no longer shows it.",
    );
    expect(moveMessage(createI18n("de", "").t, outside, items(1))).toBe(
      "1 Element nach E:\\Archive verschoben. Der Ordner gehört nicht zur Bibliothek, darum zeigt Gallery es nicht mehr.",
    );
    expect(moveMessage(createI18n("it", "").t, { ...outside, moved: 2 }, items(2))).toBe(
      "2 elementi spostati in E:\\Archive. La cartella non fa parte della raccolta, quindi Gallery non li mostra più.",
    );
  });
});

describe("what Copy to… and the Recycle Bin tell", () => {
  it("says what was copied, or how many of how many", () => {
    const copied = { copied: 3, failed: 0, destination: "D:\\Backup" };
    expect(copyMessage(en, copied, { items: 0, files: 3, folders: 0 })).toBe("Copied 3 files to D:\\Backup");
    expect(copyMessage(en, { ...copied, copied: 2, failed: 1 }, items(3))).toBe(
      "Copied 2 of 3 to D:\\Backup · 1 could not be copied",
    );
    expect(copyMessage(en, { ...copied, copied: 0, failed: 3 }, items(3))).toBe("3 could not be copied");
  });

  it("says what went to the Recycle Bin", () => {
    expect(recycleMessage(en, 2, { items: 1, files: 0, folders: 1 })).toBe(
      "Moved 1 item and 1 folder to the Recycle Bin",
    );
    expect(recycleMessage(en, 1, items(2))).toBe("Moved 1 of 2 to the Recycle Bin");
  });
});
