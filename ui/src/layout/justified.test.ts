import { describe, expect, it } from "vitest";
import type { TimelineGroup } from "../api/types";
import {
  clampAspect,
  firstBlockBelow,
  justify,
  layoutTimeline,
  rowHeightFor,
  TIMELINE_METRICS,
  visibleBlocks,
} from "./justified";

const options = { width: 1000, rowHeight: 180, gap: 4 };

function rightEdge(row: { tiles: { left: number; width: number }[] }): number {
  const last = row.tiles[row.tiles.length - 1]!;
  return last.left + last.width;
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
  const metrics = { ...options, ...TIMELINE_METRICS, grouped: true };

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
      grouped: false,
    });
    expect(layout.blocks.every((block) => block.kind === "row")).toBe(true);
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
