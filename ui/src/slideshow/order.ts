// The order a slideshow plays its items in: as the timeline has them from the item it starts at, or shuffled with that
// item first. It plays on from the end at the start again.

/** A slideshow's items as positions in its list, and where in that order it stands. */
export interface SlideshowOrder {
  /** Positions in the slideshow's list of items, in the order they play. */
  readonly order: readonly number[];
  /** Where in `order` the slideshow stands. */
  readonly at: number;
}

/** The items in the list's order, standing at `start`. */
export function inListOrder(count: number, start: number): SlideshowOrder {
  return { order: Array.from({ length: count }, (_, index) => index), at: clamp(start, count) };
}

/** The items in a random order with `first` first (Fisher–Yates over the others), standing at it. */
export function shuffled(count: number, first: number, random: () => number = Math.random): SlideshowOrder {
  const start = clamp(first, count);
  const rest = Array.from({ length: count }, (_, index) => index).filter((index) => index !== start);
  for (let index = rest.length - 1; index > 0; index -= 1) {
    const other = Math.floor(random() * (index + 1));
    [rest[index], rest[other]] = [rest[other]!, rest[index]!];
  }
  return { order: count > 0 ? [start, ...rest] : [], at: 0 };
}

/** Switches shuffling on or off, keeping the item shown now: shuffled, it comes first; in order, it stays where it is. */
export function reordered(current: SlideshowOrder, shuffle: boolean, random: () => number = Math.random): SlideshowOrder {
  const item = current.order[current.at] ?? 0;
  return shuffle ? shuffled(current.order.length, item, random) : inListOrder(current.order.length, item);
}

/** One step forward or back, from the end on to the start and from the start back to the end. */
export function step(current: SlideshowOrder, by: number): SlideshowOrder {
  const count = current.order.length;
  if (count === 0) {
    return current;
  }
  return { order: current.order, at: (((current.at + by) % count) + count) % count };
}

/** The position in the list of the item shown now. */
export function itemAt(current: SlideshowOrder): number | undefined {
  return current.order[current.at];
}

function clamp(index: number, count: number): number {
  return count === 0 ? 0 : Math.min(count - 1, Math.max(0, index));
}
