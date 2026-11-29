// The timeline as the screens use it: fetched for a query, again when items change, and indexed so that an item's
// place, its day and the order of all of them are at hand.

import { useEffect, useRef, useState } from "react";
import type { Backend } from "../api/backend";
import type { AlbumRef, ItemKind, SearchFilter, Timeline, TimelineEntry, TimelineQuery } from "../api/types";

export interface TimelineModel {
  timeline: Timeline;
  /** Every item's id in the order shown. */
  order: number[];
  /** An item's place in `order`. */
  position: Map<number, number>;
  /** For each place in `order`, the index of its group. */
  groupOf: Int32Array;
  /** For each group, the place of its first item in `order`. */
  groupStart: number[];
  /** For each group, its items' ids. */
  groupIds: number[][];
}

export function buildModel(timeline: Timeline): TimelineModel {
  const order: number[] = [];
  const position = new Map<number, number>();
  const groupStart: number[] = [];
  const groupIds: number[][] = [];
  let count = 0;
  for (const group of timeline.groups) {
    count += group.items.length;
  }
  const groupOf = new Int32Array(count);
  timeline.groups.forEach((group, groupIndex) => {
    groupStart.push(order.length);
    const ids: number[] = [];
    for (const entry of group.items) {
      groupOf[order.length] = groupIndex;
      position.set(entry[0], order.length);
      order.push(entry[0]);
      ids.push(entry[0]);
    }
    groupIds.push(ids);
  });
  return { timeline, order, position, groupOf, groupStart, groupIds };
}

export function entryAt(model: TimelineModel, index: number): TimelineEntry | undefined {
  const group = model.groupOf[index];
  if (group === undefined) {
    return undefined;
  }
  return model.timeline.groups[group]?.items[index - model.groupStart[group]!];
}

export function entryOf(model: TimelineModel, id: number): TimelineEntry | undefined {
  const index = model.position.get(id);
  return index === undefined ? undefined : entryAt(model, index);
}

export function dayOf(model: TimelineModel, id: number): string | null {
  const index = model.position.get(id);
  if (index === undefined) {
    return null;
  }
  return model.timeline.groups[model.groupOf[index]!]?.day ?? null;
}

export function kindOf(entry: TimelineEntry): ItemKind {
  return entry[2] === 1 ? "video" : "photo";
}

/** The days a set of items falls on, earliest first. */
export function daysOf(model: TimelineModel, ids: Iterable<number>): string[] {
  const groups = new Set<number>();
  for (const id of ids) {
    const index = model.position.get(id);
    if (index !== undefined) {
      groups.add(model.groupOf[index]!);
    }
  }
  const days: string[] = [];
  for (const group of groups) {
    const day = model.timeline.groups[group]?.day;
    if (day) {
      days.push(day);
    }
  }
  return days.sort();
}

/**
 * The month, `2026-11`, when the selection holds every item shown of it, on more than one day, and nothing else; else
 * null. `days` are the selection's (daysOf), `selectedCount` how many of the shown items it holds.
 */
export function wholeMonthOf(model: TimelineModel, days: readonly string[], selectedCount: number): string | null {
  const month = days[0]?.slice(0, 7);
  if (!month || days.length < 2 || days.some((day) => !day.startsWith(month))) {
    return null;
  }
  let count = 0;
  for (const group of model.timeline.groups) {
    if (group.day?.startsWith(month)) {
      count += group.items.length;
    }
  }
  return count === selectedCount ? month : null;
}

/** The selection in the order shown. */
export function inOrder(model: TimelineModel, ids: ReadonlySet<number>): number[] {
  if (ids.size === 0) {
    return [];
  }
  return model.order.filter((id) => ids.has(id));
}

/** The timeline for a query: fetched again when the query changes or `version` moves; the last one stays meanwhile. */
export function useTimelineModel(
  backend: Backend,
  query: TimelineQuery,
  version: number,
): { model: TimelineModel | null; failed: unknown } {
  const [state, setState] = useState<{ model: TimelineModel | null; failed: unknown; version: number }>({
    model: null,
    failed: null,
    version: -1,
  });
  const request = useRef(0);
  const { sort, order, show, album } = query;
  const albumKind = album?.kind ?? null;
  const albumId = album?.id ?? null;
  // A search by its value, so that a new object with the same filter fetches nothing again.
  const searchKey = query.search ? JSON.stringify(query.search) : null;

  useEffect(() => {
    const current = ++request.current;
    const albumRef: AlbumRef | null = albumKind === null || albumId === null ? null : { kind: albumKind, id: albumId };
    const search = searchKey === null ? null : (JSON.parse(searchKey) as SearchFilter);
    backend.timeline({ sort, order, show, album: albumRef, search }).then(
      (timeline) => {
        if (current === request.current) {
          setState({ model: buildModel(timeline), failed: null, version });
        }
      },
      (error: unknown) => {
        if (current === request.current) {
          setState((previous) => ({ model: previous.model, failed: error, version }));
        }
      },
    );
  }, [backend, sort, order, show, albumKind, albumId, searchKey, version]);

  return state;
}
