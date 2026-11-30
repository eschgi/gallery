// The timeline's justified rows, laid out from the items' aspect ratios alone: rows of one height, as Google Photos
// and Immich have them, so that the scroll height and the scrubber are right before a thumbnail has loaded. The
// timeline lays out every day this way, or every month's days as one, and the page draws only the blocks near the
// viewport. A day's files that are no photo or video follow its items as tiles of one size, by their kind, each kind
// under a subtitle where the day holds more than one; the page Folders puts its subfolders' tiles above everything.

import type { FileKind, GroupBy, TimelineGroup } from "../api/types";

/** The kinds of files a day shows apart, in the menu Show's order. */
export type FilePart = "documents" | "audio" | "archives" | "other";
/** What a subtitle names: a day's photos and videos, or one kind of its other files. */
export type DayPart = "items" | FilePart;
export const FILE_PARTS: readonly FilePart[] = ["documents", "audio", "archives", "other"];

export function partOf(kind: FileKind): FilePart {
  switch (kind) {
    case "pdf":
    case "document":
    case "spreadsheet":
    case "presentation":
      return "documents";
    case "audio":
      return "audio";
    case "archive":
      return "archives";
    default:
      return "other";
  }
}

export interface JustifyOptions {
  /** The width the tiles fill. */
  width: number;
  /** The height a row aims for. */
  rowHeight: number;
  /** Between tiles, across and down. */
  gap: number;
}

export interface TileBox {
  /** The item's index in the aspect ratios laid out: in the timeline, its place in the order shown. */
  index: number;
  left: number;
  width: number;
}

export interface JustifiedRow {
  top: number;
  height: number;
  tiles: TileBox[];
}

/** Aspect ratios beyond these are cropped in the grid, so that a panorama or a sliver keeps a sensible tile. */
const MIN_ASPECT = 0.5;
const MAX_ASPECT = 3;
/** A row may end a little shorter than its height when that is closer than ending much taller. */
const MIN_SHRINK = 0.75;
/** The tallest a row is stretched to, when few wide items share it. */
const MAX_STRETCH = 1.6;

export function clampAspect(aspect: number): number {
  if (!Number.isFinite(aspect) || aspect <= 0) {
    return 1;
  }
  return Math.min(MAX_ASPECT, Math.max(MIN_ASPECT, aspect));
}

/**
 * Lays out the items from `from` to `to` (all of them unless told) of the given aspect ratios into rows that fill the
 * width exactly, each as close to the row height as the items allow. The last row keeps the row height and starts at
 * the left.
 */
export function justify(
  aspects: ArrayLike<number>,
  options: JustifyOptions,
  from = 0,
  to = aspects.length,
): { rows: JustifiedRow[]; height: number } {
  const { width, rowHeight, gap } = options;
  const rows: JustifiedRow[] = [];
  if (to <= from || width <= 0 || rowHeight <= 0) {
    return { rows, height: 0 };
  }

  let start = from;
  let top = 0;
  while (start < to) {
    let sum = 0;
    let end = start;
    while (end < to) {
      const aspect = clampAspect(aspects[end]!);
      const withIt = sum + aspect;
      const widthAtHeight = withIt * rowHeight + (end - start) * gap;
      if (widthAtHeight > width && end > start) {
        const heightWithout = (width - (end - start - 1) * gap) / sum;
        const heightWith = (width - (end - start) * gap) / withIt;
        const closerWith = Math.abs(Math.log(heightWith / rowHeight)) < Math.abs(Math.log(heightWithout / rowHeight));
        if (closerWith && heightWith >= rowHeight * MIN_SHRINK) {
          sum = withIt;
          end += 1;
        }
        break;
      }
      sum = withIt;
      end += 1;
    }

    const itemCount = end - start;
    const isLast = end >= to;
    const gaps = (itemCount - 1) * gap;
    let height = (width - gaps) / sum;
    const fills = !(isLast && height > rowHeight) && height <= rowHeight * MAX_STRETCH;
    if (isLast && height > rowHeight) {
      height = rowHeight;
    }
    height = Math.min(height, rowHeight * MAX_STRETCH);
    const roundedHeight = Math.max(1, Math.round(height));

    const tiles: TileBox[] = [];
    let x = 0;
    for (let index = start; index < end; index += 1) {
      const tileWidth = clampAspect(aspects[index]!) * height;
      const left = Math.round(x);
      const right = fills && index === end - 1 ? width : Math.round(x + tileWidth);
      tiles.push({ index, left, width: Math.max(1, right - left) });
      x += tileWidth + gap;
    }
    rows.push({ top, height: roundedHeight, tiles });
    top += roundedHeight + gap;
    start = end;
  }

  return { rows, height: top - gap };
}

/** A tile of one size: an item (its place in the order shown) or a file (its group, and its place among its files). */
export interface CellBox {
  left: number;
  width: number;
  item: number | null;
  file: readonly [group: number, index: number] | null;
}

/** A subfolder's tile on the page Folders: its place in the subfolders shown. */
export interface FolderBox {
  index: number;
  left: number;
  width: number;
}

/**
 * What the timeline draws, from the top: a month's heading (its items the `count` from the place `first` on in the
 * order shown, its days the groups from `groupFrom` up to `groupTo`), a day's heading (`group`, the day's index in the
 * timeline's groups), a row of tiles, each tile's `index` the item's place in the order shown, a subtitle, a row of
 * tiles of one size, and a row of subfolders.
 */
export type Block =
  | {
      kind: "month";
      top: number;
      height: number;
      month: string;
      year: number;
      first: number;
      count: number;
      groupFrom: number;
      groupTo: number;
    }
  | { kind: "day"; top: number; height: number; group: number; year: number }
  | { kind: "row"; top: number; height: number; year: number; tiles: TileBox[] }
  | { kind: "subtitle"; top: number; height: number; year: number; part: DayPart }
  | { kind: "cells"; top: number; height: number; year: number; cells: CellBox[] }
  | { kind: "folders"; top: number; height: number; year: number; folders: FolderBox[] };

export interface TimelineLayout {
  blocks: Block[];
  height: number;
  width: number;
}

/** Tiles of one size: at least `minWidth` wide, `height` tall, `gap` apart; their padding reaches `bleed` beyond the edges. */
export interface CellOptions {
  minWidth: number;
  height: number;
  gap: number;
  bleed: number;
}

export interface TimelineLayoutOptions extends JustifyOptions {
  /** Each day under its heading, or each month's days together under the month's; null for one grid. */
  groupBy: GroupBy | null;
  monthHeight: number;
  dayHeight: number;
  /** Below a day's last row, or by month below a month's. */
  dayGap: number;
  /** The files' tiles, and every tile of a grid that mixes items and files. */
  cell?: CellOptions;
  subtitleHeight?: number;
  /** Between a day's items and its files, and between two kinds. */
  partGap?: number;
  /** The page Folders: how many subfolders head the page, and their tiles. */
  folderCount?: number;
  folder?: CellOptions;
}

export const TIMELINE_METRICS = {
  gap: 4,
  monthHeight: 60,
  dayHeight: 46,
  dayGap: 22,
  subtitleHeight: 30,
  partGap: 14,
} as const;

/** The row height for Settings.thumbnailSize 1 to 5. */
export function rowHeightFor(size: number): number {
  const heights = [112, 144, 180, 236, 312];
  return heights[Math.min(5, Math.max(1, Math.round(size))) - 1]!;
}

/**
 * A file's tile for a row height: its preview as tall as most of the row, below it its name on up to two lines, its
 * facts and, with `where`, the folder it is in. Its padding reaches into the margin, so that previews line up with
 * the photos.
 */
export function cellFor(rowHeight: number, where = true): CellOptions {
  return {
    minWidth: Math.round(rowHeight * 0.82) + 16,
    height: cellPreviewHeight(rowHeight) + (where ? 100 : 80),
    gap: 10,
    bleed: 8,
  };
}

/** The preview's height within a file's tile (cellFor). */
export function cellPreviewHeight(rowHeight: number): number {
  return Math.round(rowHeight * 0.72);
}

/** Lays tiles of one size out in rows, left to right: the boxes of each row. */
export function cellGrid<T>(things: readonly T[], width: number, cell: CellOptions): { left: number; width: number; thing: T }[][] {
  const span = width + 2 * cell.bleed;
  const columns = Math.max(1, Math.floor((span + cell.gap) / (cell.minWidth + cell.gap)));
  const cellWidth = (span - (columns - 1) * cell.gap) / columns;
  const rows: { left: number; width: number; thing: T }[][] = [];
  things.forEach((thing, index) => {
    const column = index % columns;
    if (column === 0) {
      rows.push([]);
    }
    const left = Math.round(-cell.bleed + column * (cellWidth + cell.gap));
    const right = Math.round(-cell.bleed + column * (cellWidth + cell.gap) + cellWidth);
    rows[rows.length - 1]!.push({ left, width: right - left, thing });
  });
  return rows;
}

/**
 * The whole timeline as blocks from top to bottom: each month's heading, each day's heading and the day's rows; by
 * month, each month's heading and the rows of all its days together; or, when the sort shows one grid, its rows alone.
 */
export function layoutTimeline(groups: readonly TimelineGroup[], options: TimelineLayoutOptions): TimelineLayout {
  // Every item's aspect ratio in the order shown, so that a month's rows run on from one day into the next.
  let count = 0;
  for (const group of groups) {
    count += group.items.length;
  }
  const aspects = new Float64Array(count);
  let place = 0;
  for (const group of groups) {
    for (const entry of group.items) {
      aspects[place] = entry[1] / 1000;
      place += 1;
    }
  }
  const cell = options.cell ?? cellFor(options.rowHeight);
  const subtitleHeight = options.subtitleHeight ?? TIMELINE_METRICS.subtitleHeight;
  const partGap = options.partGap ?? TIMELINE_METRICS.partGap;

  const blocks: Block[] = [];
  let top = 0;
  /** The rows of the items from `from` to `to`, below everything so far, and the gap after them. */
  const rows = (from: number, to: number, year: number, gapAfter: number) => {
    const laid = justify(aspects, options, from, to);
    for (const row of laid.rows) {
      blocks.push({ kind: "row", top: top + row.top, height: row.height, year, tiles: row.tiles });
    }
    top += laid.height + gapAfter;
  };
  /** Tiles of one size in rows, and the gap after them. */
  const cells = (things: readonly Omit<CellBox, "left" | "width">[], year: number, gapAfter: number) => {
    const laid = cellGrid(things, options.width, cell);
    laid.forEach((row, rowIndex) => {
      blocks.push({
        kind: "cells",
        top,
        height: cell.height,
        year,
        cells: row.map((box) => ({ ...box.thing, left: box.left, width: box.width })),
      });
      top += cell.height + (rowIndex === laid.length - 1 ? gapAfter : cell.gap);
    });
  };
  const subtitle = (part: DayPart, year: number) => {
    blocks.push({ kind: "subtitle", top, height: subtitleHeight, year, part });
    top += subtitleHeight;
  };
  /** A day's (or a month's) items from `from` to `to`, then the files of its groups by kind, each under a subtitle
   * where there is more than one part. */
  const body = (from: number, to: number, groupIndexes: readonly number[], year: number) => {
    const byPart = new Map<FilePart, [number, number][]>();
    for (const groupIndex of groupIndexes) {
      groups[groupIndex]!.files?.forEach((file, fileIndex) => {
        const part = partOf(file[1]);
        const list = byPart.get(part) ?? [];
        list.push([groupIndex, fileIndex]);
        byPart.set(part, list);
      });
    }
    const parts = FILE_PARTS.filter((part) => byPart.has(part));
    const titled = (to > from ? 1 : 0) + parts.length > 1;
    if (to > from) {
      if (titled) {
        subtitle("items", year);
      }
      rows(from, to, year, parts.length > 0 ? partGap : options.dayGap);
    }
    parts.forEach((part, partIndex) => {
      if (titled) {
        subtitle(part, year);
      }
      const files = byPart.get(part)!.map((file) => ({ item: null, file }));
      cells(files, year, partIndex === parts.length - 1 ? options.dayGap : partGap);
    });
  };

  // The page Folders: its subfolders first, as tiles of the files' size without where they are.
  if (options.folderCount && options.folderCount > 0) {
    const folder = options.folder ?? cellFor(options.rowHeight, false);
    const laid = cellGrid(
      Array.from({ length: options.folderCount }, (_, index) => index),
      options.width,
      folder,
    );
    laid.forEach((row, rowIndex) => {
      blocks.push({
        kind: "folders",
        top,
        height: folder.height,
        year: 0,
        folders: row.map((box) => ({ index: box.thing, left: box.left, width: box.width })),
      });
      top += folder.height + (rowIndex === laid.length - 1 ? options.dayGap : folder.gap);
    });
  }

  let start = 0;
  let index = 0;
  while (index < groups.length) {
    const group = groups[index]!;
    const day = options.groupBy === null ? null : group.day;
    if (!day) {
      if (group.sequence) {
        // Items and files in one grid of tiles of one size, in their order.
        const mixed: Omit<CellBox, "left" | "width">[] = [];
        let item = start;
        let file = 0;
        for (const next of group.sequence) {
          if (next === "i") {
            mixed.push({ item: item++, file: null });
          } else {
            mixed.push({ item: null, file: [index, file++] });
          }
        }
        cells(mixed, 0, options.gap);
      } else {
        if (group.items.length > 0) {
          rows(start, start + group.items.length, 0, options.gap);
        }
        const files = (group.files ?? []).map((_, fileIndex) => ({ item: null, file: [index, fileIndex] as const }));
        if (files.length > 0) {
          cells(files, 0, options.gap);
        }
      }
      start += group.items.length;
      index += 1;
      continue;
    }
    // Sorted by a date, newest or oldest first, a month's days follow one another.
    const month = day.slice(0, 7);
    const year = Number(day.slice(0, 4));
    let end = index;
    let monthEnd = start;
    while (end < groups.length && groups[end]!.day?.slice(0, 7) === month) {
      monthEnd += groups[end]!.items.length;
      end += 1;
    }
    blocks.push({
      kind: "month",
      top,
      height: options.monthHeight,
      month,
      year,
      first: start,
      count: monthEnd - start,
      groupFrom: index,
      groupTo: end,
    });
    top += options.monthHeight;
    if (options.groupBy === "month") {
      const monthGroups = Array.from({ length: end - index }, (_, offset) => index + offset);
      body(start, monthEnd, monthGroups, year);
    } else {
      for (let dayIndex = index; dayIndex < end; dayIndex += 1) {
        const dayEnd = start + groups[dayIndex]!.items.length;
        blocks.push({ kind: "day", top, height: options.dayHeight, group: dayIndex, year });
        top += options.dayHeight;
        body(start, dayEnd, [dayIndex], year);
        start = dayEnd;
      }
    }
    start = monthEnd;
    index = end;
  }
  return { blocks, height: Math.max(0, top), width: options.width };
}

/** The index of the first block that reaches below `y`. */
export function firstBlockBelow(blocks: readonly Block[], y: number): number {
  let low = 0;
  let high = blocks.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    const block = blocks[middle]!;
    if (block.top + block.height <= y) {
      low = middle + 1;
    } else {
      high = middle;
    }
  }
  return low;
}

/** The blocks that overlap the span from `top` to `bottom`. */
export function visibleBlocks(layout: TimelineLayout, top: number, bottom: number): Block[] {
  const visible: Block[] = [];
  for (let index = firstBlockBelow(layout.blocks, top); index < layout.blocks.length; index += 1) {
    const block = layout.blocks[index]!;
    if (block.top >= bottom) {
      break;
    }
    visible.push(block);
  }
  return visible;
}
