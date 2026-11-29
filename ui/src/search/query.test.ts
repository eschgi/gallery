import { describe, expect, it } from "vitest";
import type { SearchOverview } from "../api/types";
import { createI18n } from "../i18n/i18n";
import { cameraName, suggestionsFor, toFilter, tokenLabel, withoutWords, yearPeriod } from "./query";

const overview: SearchOverview = {
  photos: 900,
  videos: 100,
  albums: 12,
  files: 11,
  months: [
    { month: "2026-11", count: 72 },
    { month: "2026-08", count: 40 },
    { month: "2025-11", count: 41 },
    { month: "2024-08", count: 118 },
  ],
  cameras: [
    { camera: "iPhone 15 Pro", make: "Apple", count: 842 },
    { camera: "ILCE-7M3", make: "SONY", count: 120 },
  ],
  extensions: [
    { extension: "heic", items: 800, files: 0 },
    { extension: "pdf", items: 0, files: 5 },
  ],
};

describe("the search's suggestions", () => {
  const { t, f } = createI18n("en", "en-GB");
  const labels = (text: string) => suggestionsFor(text, overview, "all", t, f).map((each) => `${each.label} · ${each.detail}`);

  it("reads a month as the latest Novembers with items, and with its year as that one", () => {
    expect(labels("nov")).toEqual(["November 2026 · 72 items", "November 2025 · 41 items"]);
    expect(labels("alps november 2025")).toEqual(["November 2025 · 41 items"]);
  });

  it("reads a year, a day, a camera, an extension and a kind", () => {
    expect(labels("2024")).toEqual(["2024 · 118 items"]);
    expect(labels("28 november")[0]).toBe("28 November 2026 · taken in 28 November 2026");
    expect(labels("sony")).toEqual(["SONY ILCE-7M3 · 120 items"]);
    expect(labels("iphone")).toEqual(["iPhone 15 Pro · 842 items"]);
    expect(labels("pdf")).toEqual(["PDF · Only PDF files"]);
    expect(labels("videos")).toEqual(["Videos · 100 items"]);
    expect(labels("zebra")).toEqual([]);
  });

  it("reads the months in German too", () => {
    const german = createI18n("de", "de-DE");
    const found = suggestionsFor("märz", { ...overview, months: [{ month: "2026-03", count: 5 }] }, "all", german.t, german.f);
    expect(found.map((each) => each.label)).toEqual(["März 2026"]);
  });

  it("makes the filter of the words and the filters, the later of a kind counting", () => {
    expect(
      toFilter({
        text: " alps ",
        kind: "videos",
        tokens: [yearPeriod(2024), { type: "extension", extension: "mov" }, yearPeriod(2026)],
      }),
    ).toEqual({ text: "alps", fromDay: "2026-01-01", toDay: "2026-12-31", extension: "mov" });
    expect(tokenLabel(yearPeriod(2024), f)).toBe("2024");
    expect(tokenLabel({ type: "period", from: "2026-11-01", to: "2026-11-30" }, f)).toBe("November 2026");
  });

  it("takes the words a filter stands for off the end of the text", () => {
    expect(withoutWords("alps November 2025", "november 2025")).toBe("alps");
    expect(withoutWords("pdf", "pdf")).toBe("");
    expect(cameraName("Pixel 8", "Google")).toBe("Pixel 8");
    expect(cameraName("SM-S918B", "samsung")).toBe("samsung SM-S918B");
    expect(cameraName("Canon EOS R5", "Canon")).toBe("Canon EOS R5");
  });
});
