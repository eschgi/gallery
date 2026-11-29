import { describe, expect, it } from "vitest";
import type { Dictionary } from "./en";
import { buildLocale, createFormatter, LANGUAGES, resolveLanguage, type Language } from "./format";
import { createI18n } from "./i18n";

type AnyFunction = (...values: unknown[]) => unknown;

/** Every function of a dictionary, nested ones too, with its key. */
function functionsOf(value: object, prefix = ""): [string, AnyFunction][] {
  const found: [string, AnyFunction][] = [];
  for (const [key, entry] of Object.entries(value)) {
    if (typeof entry === "function") {
      found.push([`${prefix}${key}`, entry as AnyFunction]);
    } else if (entry && typeof entry === "object") {
      found.push(...functionsOf(entry, `${prefix}${key}.`));
    }
  }
  return found;
}

const dictionary = (language: Language): Dictionary => createI18n(language, "").t;
const keys = (language: Language) => functionsOf(dictionary(language)).map(([key]) => key);
const formatter = (language: Language, region = "") => createFormatter(language, buildLocale(language, region));

describe("every dictionary function", () => {
  for (const language of LANGUAGES) {
    it(`gives a sentence for 0, 1, 2 and 1,000 in ${language}`, () => {
      const functions = functionsOf(dictionary(language));
      expect(functions.length).toBeGreaterThan(40);
      const problems: string[] = [];
      for (const [key, write] of functions) {
        for (const count of [0, 1, 2, 1000]) {
          const text = write(count, count, count);
          if (typeof text !== "string" || text === "" || /undefined|NaN|\[object|null/.test(text)) {
            problems.push(`${key}(${count}) gave ${String(text)}`);
          }
        }
      }
      expect(problems).toEqual([]);
    });
  }

  it("has the same keys in every language", () => {
    expect(keys("de")).toEqual(keys("en"));
    expect(keys("it")).toEqual(keys("en"));
  });
});

describe("plurals", () => {
  const counts = [0, 1, 2, 1000];
  const cases: Record<Language, Record<"items" | "files" | "albumCount" | "selected", string[]>> = {
    en: {
      items: ["0 items", "1 item", "2 items", "1,000 items"],
      files: ["0 files", "1 file", "2 files", "1,000 files"],
      albumCount: ["0 albums", "1 album", "2 albums", "1,000 albums"],
      selected: ["0 selected", "1 selected", "2 selected", "1,000 selected"],
    },
    de: {
      items: ["0 Elemente", "1 Element", "2 Elemente", "1.000 Elemente"],
      files: ["0 Dateien", "1 Datei", "2 Dateien", "1.000 Dateien"],
      albumCount: ["0 Alben", "1 Album", "2 Alben", "1.000 Alben"],
      selected: ["0 ausgewählt", "1 ausgewählt", "2 ausgewählt", "1.000 ausgewählt"],
    },
    it: {
      items: ["0 elementi", "1 elemento", "2 elementi", "1000 elementi"],
      files: ["0 file", "1 file", "2 file", "1000 file"],
      albumCount: ["0 album", "1 album", "2 album", "1000 album"],
      selected: ["0 selezionati", "1 selezionato", "2 selezionati", "1000 selezionati"],
    },
  };

  for (const language of LANGUAGES) {
    it(`counts in ${language}`, () => {
      const t = dictionary(language);
      const written = Object.fromEntries(
        Object.keys(cases[language]).map((key) => [key, counts.map((count) => t[key as keyof typeof cases.en](count))]),
      );
      expect(written).toEqual(cases[language]);
    });
  }

  it("says what is read of the whole, in the case each language wants", () => {
    expect(dictionary("en").itemsOf(1, 1)).toBe("1 of 1 item");
    expect(dictionary("en").itemsOf(12480, 18207)).toBe("12,480 of 18,207 items");
    expect(dictionary("de").itemsOf(1, 1)).toBe("1 von 1 Element");
    expect(dictionary("de").itemsOf(12480, 18207)).toBe("12.480 von 18.207 Elementen");
    expect(dictionary("it").itemsOf(12480, 18207)).toBe("12.480 di 18.207 elementi");
    expect(dictionary("de").startSummary(3, 18207)).toBe("3 Ordner · etwa 18.207 Dateien");
    expect(dictionary("de").inFolders(1)).toBe("in 1 Ordner");
    expect(dictionary("de").inFolders(5)).toBe("in 5 Ordnern");
  });

  it("writes Italian millions with di", () => {
    expect(dictionary("it").items(1_000_000)).toBe("1.000.000 di elementi");
  });
});

describe("dates and numbers", () => {
  it("heads a day with a capital in every language", () => {
    expect(formatter("en").dayHeading("2026-11-28")).toBe("Saturday 28 November");
    expect(formatter("de").dayHeading("2026-11-28")).toBe("Samstag, 28. November");
    expect(formatter("it").dayHeading("2026-11-28")).toBe("Sabato 28 novembre");
    expect(formatter("it").monthHeading("2026-11")).toBe("Novembre 2026");
  });

  it("writes Italian days and months small inside a sentence", () => {
    const { t, f } = createI18n("it", "it-IT");
    expect(t.fromDay(f.day("2026-11-28"))).toBe("di sabato 28 novembre");
    expect(f.dayInSentence("2024-11-28", 2026)).toBe("giovedì 28 novembre 2024");
    expect(t.fromMonth(f.month("2026-11"))).toBe("di novembre 2026");
  });

  it("says where a selection is from, a whole month too", () => {
    const de = createI18n("de", "de-DE");
    expect(de.t.fromMonth(de.f.month("2026-11"))).toBe("vom November 2026");
    const en = createI18n("en", "en-GB");
    expect(en.t.fromMonth(en.f.month("2026-11"))).toBe("from November 2026");
    expect(en.t.selectMonth(214, en.f.month("2026-11"))).toBe("Select all 214 items of November 2026");
  });

  it("follows Windows' region for numbers", () => {
    expect(formatter("de", "de-DE").number(18207)).toBe("18.207");
    expect(formatter("de", "de-CH").number(18207)).not.toBe("18.207");
    expect(formatter("en", "en-GB").number(18207)).toBe("18,207");
    expect(formatter("it", "it-IT").number(18207)).toBe("18.207");
  });

  it("spans months and years", () => {
    const f = formatter("en");
    expect(f.span("2026-11-02", "2026-11-28")).toBe("Nov 2026");
    expect(f.span("2026-01-05", "2026-11-28")).toMatch(/^Jan\s?–\s?Nov 2026$/);
    expect(f.span("2023-01-05", "2026-11-28")).toMatch(/^2023\s?–\s?2026$/);
    expect(f.span(null, null)).toBeNull();
    expect(f.dayRange("2026-11-27", "2026-11-28")).toMatch(/^27\s?–\s?28 November 2026$/);
  });

  it("writes lengths, sizes and offsets", () => {
    const f = formatter("en");
    expect(f.duration(42_000)).toBe("0:42");
    expect(f.duration(65_000)).toBe("1:05");
    expect(f.duration(3_723_000)).toBe("1:02:03");
    expect(f.bytes(10_276_045)).toBe("9.8 MB");
    expect(f.bytes(512)).toBe("512 byte");
    expect(f.utcOffset(60)).toBe("UTC+01:00");
    expect(f.utcOffset(-330)).toBe("UTC−05:30");
    expect(f.minuteOfDay(16 * 60 + 42)).toBe("16:42");
  });
});

describe("the language", () => {
  it("is Windows' when Gallery speaks it, else English", () => {
    expect(resolveLanguage("system", ["de-CH", "en-US"])).toBe("de");
    expect(resolveLanguage("system", ["fr-FR", "it-IT"])).toBe("it");
    expect(resolveLanguage("system", ["fr-FR"])).toBe("en");
    expect(resolveLanguage("system", [])).toBe("en");
  });

  it("is the one chosen in Settings", () => {
    expect(resolveLanguage("it", ["de-DE"])).toBe("it");
    expect(resolveLanguage("nonsense", ["de-DE"])).toBe("de");
  });

  it("takes Windows' region for its formats", () => {
    expect(buildLocale("de", "de-CH")).toBe("de-CH");
    expect(buildLocale("en", "de-DE")).toBe("en-DE");
    expect(buildLocale("it", "")).toBe("it-IT");
    expect(buildLocale("en", "fr")).toBe("en-FR");
  });
});
