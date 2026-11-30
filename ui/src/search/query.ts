// A search as the search window and its page of results hold it: the words typed, the kind chosen (the chips), and the
// filters added from the suggestions (a month, a day, a year, a camera, an extension). The words are matched by the
// core; what they could mean beyond a name is read here, in the UI's language, from what there is to search
// (SearchOverview): `november` offers the Novembers with items, `pdf` the PDF files, `iphone` the iPhones.

import type { SearchFilter, SearchOverview, ShowFilter } from "../api/types";
import type { Dictionary } from "../i18n/en";
import type { Formatter } from "../i18n/format";

export type SearchKind = "all" | "albums" | "photos" | "videos" | "files";

export const SEARCH_KINDS: readonly SearchKind[] = ["all", "albums", "photos", "videos", "files"];

export type SearchToken =
  /** The days from and to, both included: a day, a month or a year. */
  | { type: "period"; from: string; to: string }
  | { type: "camera"; camera: string }
  | { type: "extension"; extension: string };

export interface SearchState {
  text: string;
  kind: SearchKind;
  tokens: SearchToken[];
}

export const EMPTY_SEARCH: SearchState = { text: "", kind: "all", tokens: [] };

/** Whether a search looks for anything. */
export function isEmptySearch(search: SearchState): boolean {
  return search.text.trim() === "" && search.tokens.length === 0;
}

/** The filter the core searches by; of two filters of one type, the later one counts. */
export function toFilter(search: SearchState): SearchFilter {
  const filter: SearchFilter = { text: search.text.trim() };
  for (const token of search.tokens) {
    if (token.type === "period") {
      filter.fromDay = token.from;
      filter.toDay = token.to;
    } else if (token.type === "camera") {
      filter.camera = token.camera;
    } else {
      filter.extension = token.extension;
    }
  }
  return filter;
}

/** The items a kind lists. */
export function showOf(kind: SearchKind): ShowFilter {
  return kind === "photos" ? "photos" : kind === "videos" ? "videos" : "all";
}

/** Text with its case and accents folded, as the core compares it. */
export function fold(text: string): string {
  return text.toLowerCase().replaceAll("ß", "ss").normalize("NFD").replace(/\p{M}/gu, "");
}

const pad = (value: number) => String(value).padStart(2, "0");
const lastDay = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate();

export function monthPeriod(month: string): SearchToken {
  const [year, number] = month.split("-").map(Number) as [number, number];
  return { type: "period", from: `${month}-01`, to: `${month}-${pad(lastDay(year, number))}` };
}

export function yearPeriod(year: number): SearchToken {
  return { type: "period", from: `${year}-01-01`, to: `${year}-12-31` };
}

/** How a filter reads on its chip: November 2026, 28 November 2026, 2024, iPhone 15 Pro, PDF. */
export function tokenLabel(token: SearchToken, f: Formatter): string {
  switch (token.type) {
    case "camera":
      return token.camera;
    case "extension":
      return token.extension.toUpperCase();
    case "period": {
      if (token.from === token.to) {
        return f.dateLong(token.from);
      }
      if (token.from.endsWith("-01-01") && token.to.endsWith("-12-31") && token.from.slice(0, 4) === token.to.slice(0, 4)) {
        return f.year(Number(token.from.slice(0, 4)));
      }
      if (token.from.slice(0, 7) === token.to.slice(0, 7)) {
        return f.monthHeading(token.from);
      }
      return f.dayRange(token.from, token.to);
    }
  }
}

/** A filter the words typed could mean, with what it finds and the words it stands for. */
export interface Suggestion {
  /** A filter to add, or a kind to choose. */
  token: SearchToken | null;
  kind: SearchKind | null;
  label: string;
  detail: string;
  /** The words of the text it takes the place of. */
  words: string;
}

/**
 * A camera as people name it: its model (iPhone 15 Pro, Pixel 8), with its make where the model is a code that does not
 * say it (ILCE-7M3 is a SONY).
 */
export function cameraName(camera: string, make: string | null): string {
  if (!make || /\p{Ll}/u.test(camera) || fold(camera).includes(fold(make.split(" ")[0] ?? make))) {
    return camera;
  }
  const brand = make.length <= 4 ? make : make.charAt(0) + make.slice(1).toLowerCase();
  return `${brand} ${camera}`;
}

/**
 * What the end of the text could mean: the last word, or the last two (`28 november`, `november 2025`). Each meaning
 * comes with what it finds, from the overview.
 */
export function suggestionsFor(
  text: string,
  overview: SearchOverview | null,
  kind: SearchKind,
  t: Dictionary,
  f: Formatter,
): Suggestion[] {
  const words = text.trim().split(/\s+/).filter((word) => word !== "");
  if (words.length === 0 || overview === null) {
    return [];
  }
  const tail = (count: number) => words.slice(-count).join(" ");
  const found: Suggestion[] = [];
  const seen = new Set<string>();
  const add = (suggestion: Suggestion) => {
    const key = JSON.stringify([suggestion.token, suggestion.kind]);
    if (!seen.has(key)) {
      seen.add(key);
      found.push(suggestion);
    }
  };
  const months = f.monthNames();
  const monthOf = (word: string): number | null => {
    const folded = fold(word).replace(/\.$/, "");
    if (folded.length < 3) {
      return null;
    }
    const index = months.long.findIndex(
      (name, position) => fold(name).startsWith(folded) || fold(months.short[position]!).replace(/\.$/, "") === folded,
    );
    return index === -1 ? null : index + 1;
  };
  const monthCount = (month: string) => overview.months.find((each) => each.month === month)?.count ?? 0;
  const monthsNamed = (month: number) => overview.months.filter((each) => Number(each.month.slice(5, 7)) === month);
  const periodSuggestion = (token: SearchToken, count: number | null, taking: string): Suggestion => ({
    token,
    kind: null,
    label: tokenLabel(token, f),
    detail: count === null ? t.takenIn(tokenLabel(token, f)) : t.itemCount(count),
    words: taking,
  });

  for (const count of [2, 1]) {
    // Two words that mean a month or a day leave their year alone.
    if (words.length < count || (count === 1 && found.length > 0)) {
      continue;
    }
    const part = tail(count);
    const pieces = part.split(" ");
    // A year: 2024.
    if (count === 1 && /^(19|20)\d{2}$/.test(part)) {
      const total = overview.months.filter((each) => each.month.startsWith(part)).reduce((sum, each) => sum + each.count, 0);
      if (total > 0) {
        add(periodSuggestion(yearPeriod(Number(part)), total, part));
      }
    }
    // A month with its year: November 2025, 2025 November.
    if (count === 2) {
      const [first, second] = pieces as [string, string];
      const year = /^(19|20)\d{2}$/.test(second) ? second : /^(19|20)\d{2}$/.test(first) ? first : null;
      const month = monthOf(year === second ? first : second);
      if (year && month) {
        const key = `${year}-${pad(month)}`;
        if (monthCount(key) > 0) {
          add(periodSuggestion(monthPeriod(key), monthCount(key), part));
        }
      }
      // A day: 28 November, November 28, the latest with items.
      const day = /^\d{1,2}\.?$/.test(first) ? Number.parseInt(first, 10) : /^\d{1,2}$/.test(second) ? Number(second) : null;
      const named = monthOf(/^\d/.test(first) ? second : first);
      if (day && named && day <= 31) {
        const latest = monthsNamed(named)[0];
        if (latest && day <= lastDay(Number(latest.month.slice(0, 4)), named)) {
          const date = `${latest.month}-${pad(day)}`;
          add(periodSuggestion({ type: "period", from: date, to: date }, null, part));
        }
      }
    }
    // A month alone: the two latest with items.
    if (count === 1) {
      const month = monthOf(part);
      if (month) {
        for (const each of monthsNamed(month).slice(0, 2)) {
          add(periodSuggestion(monthPeriod(each.month), each.count, part));
        }
      }
    }
  }

  const last = words.at(-1)!;
  const folded = fold(last);
  // A kind: photos, videos, files, albums, in the UI's language.
  for (const [key, word] of Object.entries(t.kindWords) as [Exclude<SearchKind, "all">, string][]) {
    if (folded.length >= 3 && fold(word).startsWith(folded) && kind !== key) {
      const counts = { photos: overview.photos, videos: overview.videos, files: overview.files, albums: overview.albums };
      add({
        token: null,
        kind: key,
        label: t.searchKinds[key],
        detail: key === "files" ? t.fileCount(counts.files) : key === "albums" ? t.searchKinds.albums : t.itemCount(counts[key]),
        words: last,
      });
    }
  }
  // An extension: pdf, heic.
  const extension = overview.extensions.find((each) => each.extension === folded.replace(/^\./, ""));
  if (extension) {
    add({
      token: { type: "extension", extension: extension.extension },
      kind: null,
      label: extension.extension.toUpperCase(),
      detail:
        extension.items > 0 && extension.files === 0
          ? t.itemCount(extension.items)
          : extension.items === 0
            ? t.onlyExtension(extension.extension.toUpperCase())
            : t.itemCount(extension.items + extension.files),
      words: last,
    });
  }
  // A camera: iphone, sony.
  if (folded.length >= 3) {
    for (const camera of overview.cameras) {
      const name = cameraName(camera.camera, camera.make);
      if (fold(name).split(/\s+/).some((word) => word.startsWith(folded)) && found.length < 6) {
        add({
          token: { type: "camera", camera: camera.camera },
          kind: null,
          label: name,
          detail: t.itemCount(camera.count),
          words: last,
        });
      }
    }
  }
  return found.slice(0, 4);
}

/** The text without the words a suggestion takes the place of, at its end. */
export function withoutWords(text: string, words: string): string {
  const trimmed = text.trimEnd();
  return trimmed.toLowerCase().endsWith(words.toLowerCase()) ? trimmed.slice(0, trimmed.length - words.length).trimEnd() : trimmed;
}
