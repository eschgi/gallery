import { describe, expect, it } from "vitest";
import { inListOrder, itemAt, reordered, shuffled, step } from "./order";

/** A random source that repeats the values given, for orders that are the same every time. */
function sequence(...values: number[]): () => number {
  let next = 0;
  return () => values[next++ % values.length]!;
}

describe("the slideshow's order", () => {
  it("plays the list in its order from where it starts, and on from the end at the start", () => {
    let order = inListOrder(4, 2);
    expect(itemAt(order)).toBe(2);
    order = step(order, 1);
    expect(itemAt(order)).toBe(3);
    order = step(order, 1);
    expect(itemAt(order)).toBe(0);
    order = step(order, -1);
    expect(itemAt(order)).toBe(3);
  });

  it("shuffles every item exactly once, with the one it starts at first", () => {
    const order = shuffled(6, 4, sequence(0.9, 0.1, 0.5, 0.3, 0.7));
    expect(order.order[0]).toBe(4);
    expect(order.at).toBe(0);
    expect([...order.order].sort((a, b) => a - b)).toEqual([0, 1, 2, 3, 4, 5]);
  });

  it("keeps the item shown when shuffling is switched on and off", () => {
    let order = step(inListOrder(5, 0), 3);
    expect(itemAt(order)).toBe(3);
    order = reordered(order, true, sequence(0.2, 0.8));
    expect(itemAt(order)).toBe(3);
    order = step(order, 2);
    const shown = itemAt(order);
    order = reordered(order, false);
    expect(itemAt(order)).toBe(shown);
    expect(order.order).toEqual([0, 1, 2, 3, 4]);
  });

  it("keeps a start inside the list, and an empty list as it is", () => {
    expect(itemAt(inListOrder(3, 9))).toBe(2);
    expect(itemAt(inListOrder(3, -1))).toBe(0);
    expect(step(inListOrder(0, 0), 1).order).toEqual([]);
    expect(shuffled(0, 0).order).toEqual([]);
  });
});
