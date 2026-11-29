// The timeline's justified rows, laid out from the items' aspect ratios alone: rows of one height, as Google Photos
// and Immich have them, so that the scroll height and the scrubber are right before a thumbnail has loaded. The
// timeline lays out every day this way, or every month's days as one, and the page draws only the blocks near the
// viewport.

import type { GroupBy, TimelineGroup } from "../api/types";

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

/**
 * What the timeline draws, from the top: a month's heading (its items the `count` from the place `first` on in the
 * order shown), a day's heading (`group`, the day's index in the timeline's groups) and a row of tiles, each tile's
 * `index` the item's place in the order shown.
 */
export type Block =
  | { kind: "month"; top: number; height: number; month: string; year: number; first: number; count: number }
  | { kind: "day"; top: number; height: number; group: number; year: number }
  | { kind: "row"; top: number; height: number; year: number; tiles: TileBox[] };

export interface TimelineLayout {
  blocks: Block[];
  height: number;
  width: number;
}

export interface TimelineLayoutOptions extends JustifyOptions {
  /** Each day under its heading, or each month's days together under the month's; null for one grid. */
  groupBy: GroupBy | null;
  monthHeight: number;
  dayHeight: number;
  /** Below a day's last row, or by month below a month's. */
  dayGap: number;
}

export const TIMELINE_METRICS = { gap: 4, monthHeight: 60, dayHeight: 46, dayGap: 22 } as const;

/** The row height for Settings.thumbnailSize 1 to 5. */
export function rowHeightFor(size: number): number {
  const heights = [112, 144, 180, 236, 312];
  return heights[Math.min(5, Math.max(1, Math.round(size))) - 1]!;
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

  let start = 0;
  let index = 0;
  while (index < groups.length) {
    const group = groups[index]!;
    const day = options.groupBy === null ? null : group.day;
    if (!day) {
      rows(start, start + group.items.length, 0, options.gap);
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
    blocks.push({ kind: "month", top, height: options.monthHeight, month, year, first: start, count: monthEnd - start });
    top += options.monthHeight;
    if (options.groupBy === "month") {
      rows(start, monthEnd, year, options.dayGap);
    } else {
      for (let dayIndex = index; dayIndex < end; dayIndex += 1) {
        const dayEnd = start + groups[dayIndex]!.items.length;
        blocks.push({ kind: "day", top, height: options.dayHeight, group: dayIndex, year });
        top += options.dayHeight;
        rows(start, dayEnd, year, options.dayGap);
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
