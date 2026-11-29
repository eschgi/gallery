// Selecting in the timeline: an item at a time, a whole day or month by its circle, a range with Shift, everything with
// Ctrl+A. A selection is a set of item ids; these functions return a new set and leave the old one as it was.

export type Selection = ReadonlySet<number>;

export const NOTHING_SELECTED: Selection = new Set<number>();

/** A day's or a month's circle. */
export type GroupState = "none" | "some" | "all";

export function toggleItem(selection: Selection, id: number): Selection {
  const next = new Set(selection);
  if (next.has(id)) {
    next.delete(id);
  } else {
    next.add(id);
  }
  return next;
}

export function selectedCount(selection: Selection, ids: readonly number[]): number {
  if (selection.size === 0) {
    return 0;
  }
  let count = 0;
  for (const id of ids) {
    if (selection.has(id)) {
      count += 1;
    }
  }
  return count;
}

/** A day's or a month's circle: empty, a dash when part of its items are selected, a tick when all of them are. */
export function groupState(selection: Selection, ids: readonly number[]): GroupState {
  const count = selectedCount(selection, ids);
  if (count === 0 || ids.length === 0) {
    return "none";
  }
  return count === ids.length ? "all" : "some";
}

/** Selects the whole day or month, or deselects it when all of it is selected. */
export function toggleGroup(selection: Selection, ids: readonly number[]): Selection {
  const next = new Set(selection);
  if (groupState(selection, ids) === "all") {
    for (const id of ids) {
      next.delete(id);
    }
  } else {
    for (const id of ids) {
      next.add(id);
    }
  }
  return next;
}

/** Adds every item between the last one clicked and this one, both included, in the order shown. */
export function selectRange(
  selection: Selection,
  order: readonly number[],
  position: ReadonlyMap<number, number>,
  fromId: number,
  toId: number,
): Selection {
  const from = position.get(fromId);
  const to = position.get(toId);
  if (from === undefined || to === undefined) {
    return toggleItem(selection, toId);
  }
  const next = new Set(selection);
  const [low, high] = from <= to ? [from, to] : [to, from];
  for (let index = low; index <= high; index += 1) {
    next.add(order[index]!);
  }
  return next;
}

export function selectAll(order: readonly number[]): Selection {
  return new Set(order);
}

/** Drops what is no longer shown, after the timeline changed. */
export function keepShown(selection: Selection, position: ReadonlyMap<number, number>): Selection {
  if (selection.size === 0) {
    return selection;
  }
  let changed = false;
  const next = new Set<number>();
  for (const id of selection) {
    if (position.has(id)) {
      next.add(id);
    } else {
      changed = true;
    }
  }
  return changed ? next : selection;
}
