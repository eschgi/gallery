import { describe, expect, it } from "vitest";
import type { TimelineEntry, TimelineFile, TimelineGroup } from "../api/types";
import {
  clampAspect,
  firstBlockBelow,
  justify,
  layoutTimeline,
  rowHeightFor,
  TIMELINE_METRICS,
  visibleBlocks,
  type Block,
  type TimelineLayout,
} from "./justified";

const options = { width: 1000, rowHeight: 180, gap: 4 };

function rightEdge(row: { tiles: { left: number; width: number }[] }): number {
  const last = row.tiles[row.tiles.length - 1]!;
  return last.left + last.width;
}

/** Every tile's place, from the top. */
function places(layout: TimelineLayout): number[] {
  return layout.blocks.flatMap((block) => (block.kind === "row" ? block.tiles.map((tile) => tile.index) : []));
}

function monthsOf(layout: TimelineLayout) {
  return layout.blocks.filter((block): block is Extract<Block, { kind: "month" }> => block.kind === "month");
}

function rowsOf(layout: TimelineLayout) {
  return layout.blocks.filter((block): block is Extract<Block, { kind: "row" }> => block.kind === "row");
}

describe("justify", () => {
  it("lays out nothing for no items or no width", () => {
    expect(justify([], options)).toEqual({ rows: [], height: 0 });
    expect(justify([1.5, 1.5], { ...options, width: 0 })).toEqual({ rows: [], height: 0 });
  });

  it("fills the width exactly with every row but the last", () => {
    const aspects = [1.5, 0.75, 1.33, 1.78, 1, 1.5, 0.67, 2, 1.5, 1.33, 0.75, 1.5, 1.78, 1, 1.5];
    const { rows } = justify(aspects, options);
    expect(rows.length).toBeGreaterThan(2);
    for (const row of rows.slice(0, -1)) {
      expect(rightEdge(row)).toBe(options.width);
    }
  });

  it("keeps rows near the row height", () => {
    const aspects = Array.from({ length: 60 }, (_, index) => [1.5, 0.75, 1.33, 1.78, 1, 0.67][index % 6]!);
    const { rows } = justify(aspects, options);
    for (const row of rows) {
      expect(row.height).toBeGreaterThanOrEqual(options.rowHeight * 0.75 - 1);
      expect(row.height).toBeLessThanOrEqual(options.rowHeight * 1.6 + 1);
    }
  });

  it("places every item once, in order, without overlaps, a gap apart", () => {
    const aspects = [1.5, 1.5, 0.75, 1.78, 1, 1.33, 1.5, 0.67, 2];
    const { rows } = justify(aspects, options);
    const indices = rows.flatMap((row) => row.tiles.map((tile) => tile.index));
    expect(indices).toEqual(aspects.map((_, index) => index));
    for (const row of rows) {
      row.tiles.slice(1).forEach((tile, at) => {
        const previous = row.tiles[at]!;
        expect(tile.left - (previous.left + previous.width)).toBeGreaterThanOrEqual(options.gap - 1);
        expect(tile.left - (previous.left + previous.width)).toBeLessThanOrEqual(options.gap + 1);
      });
    }
  });

  it("does not stretch a short last row", () => {
    const { rows } = justify([1.5, 1], options);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.height).toBe(options.rowHeight);
    expect(rightEdge(rows[0]!)).toBeLessThan(options.width);
    expect(rows[0]!.tiles[0]!.left).toBe(0);
  });

  it("stacks rows a gap apart and sums their heights", () => {
    const { rows, height } = justify(Array.from({ length: 12 }, () => 1.5), options);
    rows.slice(1).forEach((row, at) => {
      const previous = rows[at]!;
      expect(row.top).toBe(previous.top + previous.height + options.gap);
    });
    const last = rows[rows.length - 1]!;
    expect(height).toBe(last.top + last.height);
  });

  it("gives a panorama wider than the window a row of its own that fits", () => {
    const { rows } = justify([3, 1.5], { ...options, width: 400 });
    expect(rows[0]!.tiles).toHaveLength(1);
    expect(rows[0]!.tiles[0]!.width).toBe(400);
    expect(rows[0]!.height).toBeLessThan(options.rowHeight);
  });

  it("lays out a part of the aspects, its tiles at their index in all of them", () => {
    const aspects = [1.5, 1.5, 0.75, 1.78, 1, 1.33];
    const { rows } = justify(aspects, options, 2, 5);
    expect(rows.flatMap((row) => row.tiles.map((tile) => tile.index))).toEqual([2, 3, 4]);
    expect(justify(aspects, options, 3, 3)).toEqual({ rows: [], height: 0 });
  });

  it("crops aspects beyond 1:2 and 3:1", () => {
    expect(clampAspect(10)).toBe(3);
    expect(clampAspect(0.1)).toBe(0.5);
    expect(clampAspect(Number.NaN)).toBe(1);
    expect(clampAspect(1.5)).toBe(1.5);
  });
});

describe("layoutTimeline", () => {
  const groups: TimelineGroup[] = [
    { day: "2026-11-28", items: [[1, 1500, 0, 0, 600, 1], [2, 750, 1, 42_000, 610, 1], [3, 1333, 0, 0, 620, 1]] },
    { day: "2026-11-27", items: [[4, 1500, 0, 0, 600, 1]] },
    { day: "2026-10-31", items: [[5, 1778, 0, 0, 600, 1], [6, 1000, 0, 0, 601, 1]] },
  ];
  const metrics = { ...options, ...TIMELINE_METRICS, groupBy: "day" as const };

  it("heads each month and each day", () => {
    const layout = layoutTimeline(groups, metrics);
    const kinds = layout.blocks.map((block) => block.kind);
    expect(kinds).toEqual(["month", "day", "row", "day", "row", "month", "day", "row"]);
    const months = layout.blocks.filter((block) => block.kind === "month");
    expect(months.map((block) => (block.kind === "month" ? block.month : ""))).toEqual(["2026-11", "2026-10"]);
  });

  it("orders the blocks from the top, none overlapping", () => {
    const layout = layoutTimeline(groups, metrics);
    layout.blocks.slice(1).forEach((block, at) => {
      const previous = layout.blocks[at]!;
      expect(block.top).toBeGreaterThanOrEqual(previous.top + previous.height);
    });
    const last = layout.blocks[layout.blocks.length - 1]!;
    expect(layout.height).toBeGreaterThanOrEqual(last.top + last.height);
  });

  it("shows one grid without headings when the sort is by name or size", () => {
    const layout = layoutTimeline([{ day: null, items: groups.flatMap((group) => group.items) }], {
      ...metrics,
      groupBy: null,
    });
    expect(layout.blocks.every((block) => block.kind === "row")).toBe(true);
  });

  it("runs a month's days together under the month's heading when grouped by month", () => {
    const layout = layoutTimeline(groups, { ...metrics, groupBy: "month" });
    expect(layout.blocks.map((block) => block.kind)).toEqual(["month", "row", "month", "row"]);
    // November's two days share one row.
    expect(rowsOf(layout).map((row) => row.tiles.map((tile) => tile.index))).toEqual([
      [0, 1, 2, 3],
      [4, 5],
    ]);
  });

  it("gives each month's heading the places of its items, by day and by month", () => {
    for (const groupBy of ["day", "month"] as const) {
      const months = monthsOf(layoutTimeline(groups, { ...metrics, groupBy }));
      expect(months.map((block) => [block.month, block.first, block.count])).toEqual([
        ["2026-11", 0, 4],
        ["2026-10", 4, 2],
      ]);
    }
  });

  it("points each tile at the item's place in the whole timeline, every item once", () => {
    for (const groupBy of ["day", "month", null] as const) {
      expect(places(layoutTimeline(groups, { ...metrics, groupBy }))).toEqual([0, 1, 2, 3, 4, 5]);
    }
  });

  it("fills the width with every row of a month but its last, across its days", () => {
    const aspectsMilli = [1500, 750, 1333];
    const days: TimelineGroup[] = Array.from({ length: 12 }, (_, day) => ({
      day: `2026-11-${String(28 - day).padStart(2, "0")}`,
      items: aspectsMilli.slice(0, 1 + (day % 3)).map((aspect, at): TimelineEntry => [day * 10 + at, aspect, 0, 0, 600, 1]),
    }));
    const rows = rowsOf(layoutTimeline(days, { ...metrics, groupBy: "month" }));
    expect(rows.length).toBeGreaterThan(2);
    for (const row of rows.slice(0, -1)) {
      expect(rightEdge(row)).toBe(options.width);
    }
  });

  it("is far shorter by month where the days hold few items", () => {
    const days: TimelineGroup[] = Array.from({ length: 28 }, (_, day) => ({
      day: `2026-11-${String(28 - day).padStart(2, "0")}`,
      items: [
        [day * 2, 1500, 0, 0, 600, 1],
        [day * 2 + 1, 1333, 0, 0, 610, 1],
      ],
    }));
    const byDay = layoutTimeline(days, metrics);
    const byMonth = layoutTimeline(days, { ...metrics, groupBy: "month" });
    expect(byMonth.height).toBeLessThan(byDay.height / 2);
    expect(places(byMonth)).toEqual(places(byDay));
  });

  it("lays out 100,000 items by month, each once and in order", () => {
    const days: TimelineGroup[] = [];
    let id = 0;
    for (let day = 0; day < 4000; day += 1) {
      const date = new Date(Date.UTC(2026, 10, 28) - day * 86_400_000).toISOString().slice(0, 10);
      days.push({
        day: date,
        items: Array.from({ length: 25 }, (_, at): TimelineEntry => [(id += 1), [1500, 750, 1333, 1778, 1000][at % 5]!, 0, 0, 600, 1]),
      });
    }
    const layout = layoutTimeline(days, { ...metrics, groupBy: "month" });
    const laidOut = places(layout);
    expect(laidOut).toHaveLength(100_000);
    expect(laidOut.every((place, at) => place === at)).toBe(true);
    expect(monthsOf(layout).reduce((sum, block) => sum + block.count, 0)).toBe(100_000);
  });

  it("finds the blocks near the viewport", () => {
    const layout = layoutTimeline(groups, metrics);
    expect(firstBlockBelow(layout.blocks, 0)).toBe(0);
    expect(firstBlockBelow(layout.blocks, layout.height + 10)).toBe(layout.blocks.length);
    const day = layout.blocks[3]!;
    const visible = visibleBlocks(layout, day.top, day.top + 1);
    expect(visible).toEqual([day]);
  });
});

describe("rowHeightFor", () => {
  it("grows with the thumbnail size, the middle one 180 px", () => {
    const heights = [1, 2, 3, 4, 5].map(rowHeightFor);
    expect(heights[2]).toBe(180);
    expect([...heights].sort((a, b) => a - b)).toEqual(heights);
    expect(rowHeightFor(0)).toBe(heights[0]);
    expect(rowHeightFor(9)).toBe(heights[4]);
  });
});

const item = (id: number): TimelineEntry => [id, 1500, 0, 0, 600, 1];
const file = (id: number, kind: TimelineFile[1]): TimelineFile => [id, kind, `file ${id}`, 1000, 600, 1, 1];

function partsOf(layout: TimelineLayout) {
  return layout.blocks.flatMap((block) => (block.kind === "subtitle" ? [block.part] : []));
}

function cellFiles(layout: TimelineLayout) {
  return layout.blocks.flatMap((block) => (block.kind === "cells" ? block.cells.map((cell) => cell.file) : []));
}

describe("layoutTimeline with files", () => {
  const timelineOptions = {
    ...options,
    groupBy: "day" as const,
    monthHeight: TIMELINE_METRICS.monthHeight,
    dayHeight: TIMELINE_METRICS.dayHeight,
    dayGap: TIMELINE_METRICS.dayGap,
  };

  it("follows a day's items with its files by kind, a subtitle over each where there are several", () => {
    const groups: TimelineGroup[] = [
      { day: "2026-11-28", items: [item(1), item(2)], files: [file(7, "audio"), file(8, "pdf"), file(9, "spreadsheet")] },
      { day: "2026-11-27", items: [], files: [file(10, "pdf")] },
    ];
    const layout = layoutTimeline(groups, timelineOptions);
    expect(partsOf(layout)).toEqual(["items", "documents", "audio"]);
    // Documents before audio, as the menu Show has them; the day with one kind has no subtitle.
    expect(cellFiles(layout)).toEqual([
      [0, 1],
      [0, 2],
      [0, 0],
      [1, 0],
    ]);
    const kinds = layout.blocks.map((block) => block.kind);
    expect(kinds).toEqual(["month", "day", "subtitle", "row", "subtitle", "cells", "subtitle", "cells", "day", "cells"]);
    for (let index = 1; index < layout.blocks.length; index += 1) {
      const above = layout.blocks[index - 1]!;
      expect(layout.blocks[index]!.top).toBeGreaterThanOrEqual(above.top + above.height);
    }
  });

  it("lines the files' previews up with the items: their padding reaches beyond the edges", () => {
    const layout = layoutTimeline(
      [{ day: "2026-11-28", items: [item(1)], files: [file(7, "pdf"), file(8, "pdf")] }],
      timelineOptions,
    );
    const row = layout.blocks.find((block) => block.kind === "cells")!;
    expect(row.kind === "cells" && row.cells[0]!.left).toBe(-8);
    const lastCells = layout.blocks.filter((block) => block.kind === "cells");
    expect(lastCells.length).toBe(1);
  });

  it("mixes items and files in one grid of their order when the sort is by name", () => {
    const layout = layoutTimeline(
      [{ day: null, items: [item(1), item(2)], files: [file(7, "pdf")], sequence: "ifi" }],
      { ...timelineOptions, groupBy: null },
    );
    const cells = layout.blocks.flatMap((block) => (block.kind === "cells" ? block.cells : []));
    expect(cells.map((cell) => (cell.item !== null ? `i${cell.item}` : `f${cell.file![1]}`))).toEqual(["i0", "f0", "i1"]);
    expect(layout.blocks.some((block) => block.kind === "row")).toBe(false);
  });

  it("heads the page Folders with its subfolders", () => {
    const layout = layoutTimeline([{ day: "2026-11-28", items: [item(1)] }], { ...timelineOptions, folderCount: 5 });
    const folderRows = layout.blocks.filter((block) => block.kind === "folders");
    expect(folderRows.flatMap((block) => (block.kind === "folders" ? block.folders.map((box) => box.index) : []))).toEqual([
      0, 1, 2, 3, 4,
    ]);
    expect(layout.blocks[0]!.kind).toBe("folders");
  });
});
