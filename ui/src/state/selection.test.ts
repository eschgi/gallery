import { describe, expect, it } from "vitest";
import {
  groupState,
  keepShown,
  NOTHING_SELECTED,
  selectAll,
  selectedCount,
  selectRange,
  toggleGroup,
  toggleItem,
} from "./selection";

const day = [11, 12, 13, 14];
const order = [1, 2, 3, 4, 5, 6, 7, 8];
const position = new Map(order.map((id, index) => [id, index]));

describe("toggleItem", () => {
  it("selects an item and deselects it again, leaving the old selection as it was", () => {
    const once = toggleItem(NOTHING_SELECTED, 3);
    expect([...once]).toEqual([3]);
    expect(NOTHING_SELECTED.size).toBe(0);
    expect(toggleItem(once, 3).size).toBe(0);
  });
});

describe("a day's or a month's circle", () => {
  it("is empty, partial or full", () => {
    expect(groupState(NOTHING_SELECTED, day)).toBe("none");
    expect(groupState(new Set([12]), day)).toBe("some");
    expect(groupState(new Set(day), day)).toBe("all");
    expect(groupState(new Set([99]), day)).toBe("none");
    expect(groupState(new Set([1]), [])).toBe("none");
  });

  it("selects the whole day from nothing and from part of it", () => {
    expect([...toggleGroup(NOTHING_SELECTED, day)].sort()).toEqual(day);
    expect([...toggleGroup(new Set([12, 99]), day)].sort()).toEqual([...day, 99]);
  });

  it("deselects the whole day when all of it is selected, keeping other days", () => {
    const next = toggleGroup(new Set([...day, 99]), day);
    expect([...next]).toEqual([99]);
  });

  it("counts what is selected of a day", () => {
    expect(selectedCount(new Set([11, 14, 99]), day)).toBe(2);
    expect(selectedCount(NOTHING_SELECTED, day)).toBe(0);
  });
});

describe("selectRange", () => {
  it("adds every item between the last one clicked and this one, both ways", () => {
    expect([...selectRange(NOTHING_SELECTED, order, position, 2, 5)].sort()).toEqual([2, 3, 4, 5]);
    expect([...selectRange(NOTHING_SELECTED, order, position, 6, 4)].sort()).toEqual([4, 5, 6]);
  });

  it("keeps what was selected before", () => {
    expect([...selectRange(new Set([8]), order, position, 1, 2)].sort()).toEqual([1, 2, 8]);
  });

  it("selects just the item when the last one clicked is gone", () => {
    expect([...selectRange(NOTHING_SELECTED, order, position, 42, 3)]).toEqual([3]);
  });
});

describe("selectAll and keepShown", () => {
  it("selects everything shown", () => {
    expect(selectAll(order).size).toBe(order.length);
  });

  it("drops what is no longer shown, and keeps the same set when nothing went", () => {
    const selection = new Set([1, 2, 42]);
    expect([...keepShown(selection, position)]).toEqual([1, 2]);
    const unchanged = new Set([1, 2]);
    expect(keepShown(unchanged, position)).toBe(unchanged);
  });
});
