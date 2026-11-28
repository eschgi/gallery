// Searching albums: by name, by the folder's path and by the months and years as the language shown writes them; a
// substring of each word typed, whatever its case and accents (uber finds Über), those matched by name first.

import type { AlbumSummary } from "../api/types";

/** A [start, end) span in the original text. */
export type Range = readonly [number, number];

export interface Folded {
  text: string;
  /** For each character of the folded text, where it came from in the original. */
  origin: number[];
}

const SPECIAL: Record<string, string> = { ß: "ss", æ: "ae", œ: "oe", ø: "o", ł: "l", đ: "d", "’": "'", "‘": "'", "`": "'" };

/** Lower case without accents, keeping track of where each character came from. */
export function fold(text: string): Folded {
  let folded = "";
  const origin: number[] = [];
  let index = 0;
  for (const character of text) {
    const lower = character.toLowerCase();
    const plain = SPECIAL[lower] ?? lower.normalize("NFD").replace(/\p{M}+/gu, "");
    for (let offset = 0; offset < plain.length; offset += 1) {
      origin.push(index);
    }
    folded += plain;
    index += character.length;
  }
  return { text: folded, origin };
}

export function foldText(text: string): string {
  return fold(text).text;
}

/** The words of a query, folded; empty when there is nothing to search for. */
export function queryWords(query: string): string[] {
  return foldText(query)
    .split(/\s+/)
    .filter((word) => word.length > 0);
}

/** Where the words occur in the text, as spans of the original. */
export function findRanges(text: string, words: readonly string[]): Range[] {
  const folded = fold(text);
  const ranges: Range[] = [];
  for (const word of words) {
    let from = 0;
    for (;;) {
      const at = folded.text.indexOf(word, from);
      if (at < 0) {
        break;
      }
      const start = folded.origin[at]!;
      const lastOrigin = folded.origin[at + word.length - 1]!;
      const lastCharacter = text.codePointAt(lastOrigin)!;
      ranges.push([start, lastOrigin + (lastCharacter > 0xffff ? 2 : 1)]);
      from = at + word.length;
    }
  }
  return mergeRanges(ranges);
}

export function mergeRanges(ranges: readonly Range[]): Range[] {
  const sorted = [...ranges].sort((a, b) => a[0] - b[0]);
  const merged: [number, number][] = [];
  for (const [start, end] of sorted) {
    const last = merged[merged.length - 1];
    if (last && start <= last[1]) {
      last[1] = Math.max(last[1], end);
    } else {
      merged.push([start, end]);
    }
  }
  return merged;
}

/** Splits a text into plain and marked parts. */
export function highlight(text: string, ranges: readonly Range[]): { text: string; hit: boolean }[] {
  const parts: { text: string; hit: boolean }[] = [];
  let at = 0;
  for (const [start, end] of ranges) {
    if (start > at) {
      parts.push({ text: text.slice(at, start), hit: false });
    }
    parts.push({ text: text.slice(start, end), hit: true });
    at = end;
  }
  if (at < text.length) {
    parts.push({ text: text.slice(at), hit: false });
  }
  return parts;
}

export type MatchField = "name" | "folder" | "date";

export interface AlbumMatch {
  album: AlbumSummary;
  /** Where the best of the match is: by name first, then by folder, then by date. */
  field: MatchField;
  nameRanges: Range[];
  pathRanges: Range[];
}

/**
 * The albums every word of the query matches in their name, folder or dates. Albums matched wholly by name come first,
 * then those matched partly by name, then by folder, then by date; within each, the order given.
 * `dateWords` gives an album's months and years in the language shown.
 */
export function searchAlbums(
  albums: readonly AlbumSummary[],
  query: string,
  dateWords: (album: AlbumSummary) => string,
): AlbumMatch[] {
  const words = queryWords(query);
  if (words.length === 0) {
    return albums.map((album) => ({ album, field: "name", nameRanges: [], pathRanges: [] }));
  }
  const ranked: { match: AlbumMatch; rank: number; order: number }[] = [];
  albums.forEach((album, order) => {
    const name = foldText(album.name);
    const path = album.path ? foldText(album.path) : "";
    let dates: string | null = null;
    let inName = 0;
    let inPath = 0;
    for (const word of words) {
      if (name.includes(word)) {
        inName += 1;
      } else if (path.includes(word)) {
        inPath += 1;
      } else {
        dates ??= foldText(dateWords(album));
        if (!dates.includes(word)) {
          return;
        }
      }
    }
    const rank = inName === words.length ? 0 : inName > 0 ? 1 : inPath > 0 ? 2 : 3;
    const field: MatchField = rank <= 1 ? "name" : rank === 2 ? "folder" : "date";
    ranked.push({
      match: {
        album,
        field,
        nameRanges: findRanges(album.name, words),
        pathRanges: album.path ? findRanges(album.path, words) : [],
      },
      rank,
      order,
    });
  });
  ranked.sort((a, b) => a.rank - b.rank || a.order - b.order);
  return ranked.map((entry) => entry.match);
}
