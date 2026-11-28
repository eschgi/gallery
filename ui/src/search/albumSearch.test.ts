import { describe, expect, it } from "vitest";
import type { AlbumSummary } from "../api/types";
import { findRanges, fold, foldText, highlight, queryWords, searchAlbums } from "./albumSearch";

function album(id: number, name: string, extra: Partial<AlbumSummary> = {}): AlbumSummary {
  return {
    kind: "own",
    id,
    name,
    itemCount: 1,
    firstDay: null,
    lastDay: null,
    coverItemId: null,
    coverStamp: null,
    path: null,
    parentPath: null,
    changedAt: null,
    hidden: false,
    ...extra,
  };
}

const albums: AlbumSummary[] = [
  album(1, "Über den Wolken"),
  album(2, "Herbstspaziergänge", { firstDay: "2026-10-01", lastDay: "2026-11-20" }),
  album(3, "2026-11 Alps weekend", {
    kind: "folder",
    path: "D:\\Photos\\2026\\2026-11 Alps weekend",
    parentPath: "D:\\Photos\\2026",
  }),
  album(4, "Passeggiate d’autunno"),
  album(5, "Lake Como", { kind: "folder", path: "D:\\Alps\\Lake Como", parentPath: "D:\\Alps" }),
  album(6, "Wallpapers", { firstDay: "2023-01-03", lastDay: "2023-02-10" }),
];

const dateWords = (entry: AlbumSummary) =>
  entry.firstDay ? `${entry.firstDay.slice(0, 4)} January February October November` : "";

describe("fold", () => {
  it("ignores case and accents, and keeps where each character came from", () => {
    expect(foldText("Über")).toBe("uber");
    expect(foldText("Straße")).toBe("strasse");
    expect(foldText("d’autunno")).toBe("d'autunno");
    const folded = fold("Äb");
    expect(folded.text).toBe("ab");
    expect(folded.origin).toEqual([0, 1]);
  });

  it("splits a query into words, nothing for blanks", () => {
    expect(queryWords("  Alps   Weekend ")).toEqual(["alps", "weekend"]);
    expect(queryWords("   ")).toEqual([]);
  });
});

describe("searchAlbums", () => {
  const names = (query: string) => searchAlbums(albums, query, dateWords).map((match) => match.album.name);

  it("finds a substring whatever its case and accents", () => {
    expect(names("uber")).toEqual(["Über den Wolken"]);
    expect(names("GANGE")).toEqual(["Herbstspaziergänge"]);
    expect(names("d'autunno")).toEqual(["Passeggiate d’autunno"]);
  });

  it("puts albums matched by name before those matched by folder, and those before dates", () => {
    // "alps" is in one album's name and in the other's folder.
    expect(names("alps")).toEqual(["2026-11 Alps weekend", "Lake Como"]);
    expect(searchAlbums(albums, "alps", dateWords).map((match) => match.field)).toEqual(["name", "folder"]);
  });

  it("finds albums by their dates", () => {
    expect(names("2023")).toEqual(["Wallpapers"]);
    expect(names("november 2026")).toEqual(["Herbstspaziergänge"]);
  });

  it("needs every word to match somewhere", () => {
    expect(names("alps weekend")).toEqual(["2026-11 Alps weekend"]);
    expect(names("alps zurich")).toEqual([]);
  });

  it("gives back every album, as they were, without a query", () => {
    expect(names("")).toEqual(albums.map((entry) => entry.name));
  });

  it("marks the match in the original name", () => {
    const [match] = searchAlbums(albums, "uber", dateWords);
    expect(match!.nameRanges).toEqual([[0, 4]]);
    expect(highlight("Über den Wolken", match!.nameRanges)).toEqual([
      { text: "Über", hit: true },
      { text: " den Wolken", hit: false },
    ]);
  });
});

describe("findRanges", () => {
  it("marks every occurrence, merging those that touch", () => {
    expect(findRanges("Herbstspaziergänge", ["gange"])).toEqual([[13, 18]]);
    expect(findRanges("abab", ["ab"])).toEqual([[0, 4]]);
    expect(findRanges("Alps weekend", ["alps", "week"])).toEqual([
      [0, 4],
      [5, 9],
    ]);
  });
});
