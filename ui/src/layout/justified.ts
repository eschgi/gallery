// The timeline's justified rows, laid out from the items' aspect ratios alone: rows of one height, as Google Photos
// and Immich have them, so that the scroll height and the scrubber are right before a thumbnail has loaded. The
// timeline lays out every day this way and the page draws only the blocks near the viewport.

import type { TimelineGroup } from "../api/types";

export interface JustifyOptions {
  /** The width the tiles fill. */
  width: number;
  /** The height a row aims for. */
  rowHeight: number;
  /** Between tiles, across and down. */
  gap: number;
}

export interface TileBox {
  /** The item's index in its group. */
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
 * Lays out items of the given aspect ratios into rows that fill the width exactly, each as close to the row height as
 * the items allow. The last row keeps the row height and starts at the left.
 */
export function justify(aspects: ArrayLike<number>, options: JustifyOptions): { rows: JustifiedRow[]; height: number } {
  const { width, rowHeight, gap } = options;
  const rows: JustifiedRow[] = [];
  const count = aspects.length;
  if (count === 0 || width <= 0 || rowHeight <= 0) {
    return { rows, height: 0 };
  }

  let start = 0;
  let top = 0;
  while (start < count) {
    let sum = 0;
    let end = start;
    while (end < count) {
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
    const isLast = end >= count;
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

export type Block =
  | { kind: "month"; top: number; height: number; month: string; year: number }
  | { kind: "day"; top: number; height: number; group: number; year: number }
  | { kind: "row"; top: number; height: number; group: number; year: number; tiles: TileBox[] };

export interface TimelineLayout {
  blocks: Block[];
  height: number;
  width: number;
}

export interface TimelineLayoutOptions extends JustifyOptions {
  grouped: boolean;
  monthHeight: number;
  dayHeight: number;
  /** Below a day's last row. */
  dayGap: number;
}

export const TIMELINE_METRICS = { gap: 4, monthHeight: 60, dayHeight: 46, dayGap: 22 } as const;

/** The row height for Settings.thumbnailSize 1 to 5. */
export function rowHeightFor(size: number): number {
  const heights = [112, 144, 180, 236, 312];
  return heights[Math.min(5, Math.max(1, Math.round(size))) - 1]!;
}

/**
 * The whole timeline as blocks from top to bottom: each month's heading, each day's heading and the day's rows; or,
 * when the sort shows one grid, its rows alone.
 */
export function layoutTimeline(groups: readonly TimelineGroup[], options: TimelineLayoutOptions): TimelineLayout {
  const blocks: Block[] = [];
  let top = 0;
  let month = "";
  groups.forEach((group, groupIndex) => {
    const aspects = group.items.map((entry) => entry[1] / 1000);
    const { rows, height } = justify(aspects, options);
    const day = options.grouped ? group.day : null;
    const year = day ? Number(day.slice(0, 4)) : 0;
    if (day) {
      const groupMonth = day.slice(0, 7);
      if (groupMonth !== month) {
        month = groupMonth;
        blocks.push({ kind: "month", top, height: options.monthHeight, month, year });
        top += options.monthHeight;
      }
      blocks.push({ kind: "day", top, height: options.dayHeight, group: groupIndex, year });
      top += options.dayHeight;
    }
    for (const row of rows) {
      blocks.push({ kind: "row", top: top + row.top, height: row.height, group: groupIndex, year, tiles: row.tiles });
    }
    top += height + (day ? options.dayGap : options.gap);
  });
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
