// The timeline as the screens use it: fetched for a query, again when items change, and indexed so that an item's
// place, its day and the order of all of them are at hand. Files that are no photo or video are selected beside the
// items under keys of their own (fileKey), so that one selection holds both; the viewer and the slideshow go through
// the items alone.

import { useEffect, useRef, useState } from "react";
import type { Backend } from "../api/backend";
import type {
  AlbumRef,
  ItemKind,
  SearchFilter,
  Selection as Operands,
  Timeline,
  TimelineEntry,
  TimelineFile,
  TimelineQuery,
} from "../api/types";

/** A file's key in a selection: its id made negative, which no item's id is. */
export const fileKey = (id: number): number => -id;
export const isFileKey = (key: number): boolean => key < 0;
export const fileIdOf = (key: number): number => -key;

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
  /** For each group, what its circle selects: its items' ids and its files' keys. */
  groupIds: number[][];
  /** Everything a selection can hold, in the order shown: items' ids and files' keys. */
  selectable: number[];
  /** A selectable's place in `selectable`. */
  selectablePosition: Map<number, number>;
  /** The group each selectable is in. */
  groupOfKey: Map<number, number>;
  /** A file by its key: its group and its place among the group's files. */
  fileAt: Map<number, readonly [group: number, index: number]>;
}

export function buildModel(timeline: Timeline): TimelineModel {
  const order: number[] = [];
  const position = new Map<number, number>();
  const groupStart: number[] = [];
  const groupIds: number[][] = [];
  const selectable: number[] = [];
  const selectablePosition = new Map<number, number>();
  const groupOfKey = new Map<number, number>();
  const fileAt = new Map<number, readonly [number, number]>();
  let count = 0;
  for (const group of timeline.groups) {
    count += group.items.length;
  }
  const groupOf = new Int32Array(count);
  const addSelectable = (key: number, groupIndex: number) => {
    selectablePosition.set(key, selectable.length);
    selectable.push(key);
    groupOfKey.set(key, groupIndex);
  };
  timeline.groups.forEach((group, groupIndex) => {
    groupStart.push(order.length);
    const ids: number[] = [];
    for (const entry of group.items) {
      groupOf[order.length] = groupIndex;
      position.set(entry[0], order.length);
      order.push(entry[0]);
      ids.push(entry[0]);
    }
    const files = group.files ?? [];
    files.forEach((file, index) => {
      fileAt.set(fileKey(file[0]), [groupIndex, index]);
      ids.push(fileKey(file[0]));
    });
    // In the order shown: one grid by name or size tells it, a day shows its items first.
    if (group.sequence) {
      let item = 0;
      let file = 0;
      for (const next of group.sequence) {
        if (next === "i") {
          addSelectable(group.items[item++]![0], groupIndex);
        } else {
          addSelectable(fileKey(files[file++]![0]), groupIndex);
        }
      }
    } else {
      for (const entry of group.items) {
        addSelectable(entry[0], groupIndex);
      }
      for (const file of files) {
        addSelectable(fileKey(file[0]), groupIndex);
      }
    }
    groupIds.push(ids);
  });
  return { timeline, order, position, groupOf, groupStart, groupIds, selectable, selectablePosition, groupOfKey, fileAt };
}

/** A file of the timeline by its key in a selection. */
export function fileOf(model: TimelineModel, key: number): TimelineFile | undefined {
  const at = model.fileAt.get(key);
  return at ? model.timeline.groups[at[0]]?.files?.[at[1]] : undefined;
}

/** What a selection holds for the app's operations: items, files and, on the page Folders, folders. */
export function operandsOf(keys: Iterable<number>, folders: Iterable<number> = []): Operands {
  const items: number[] = [];
  const files: number[] = [];
  for (const key of keys) {
    if (isFileKey(key)) {
      files.push(fileIdOf(key));
    } else {
      items.push(key);
    }
  }
  return { items, files, folders: [...folders] };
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

/** The days a set of items and files falls on, earliest first. */
export function daysOf(model: TimelineModel, ids: Iterable<number>): string[] {
  const groups = new Set<number>();
  for (const id of ids) {
    const group = model.groupOfKey.get(id);
    if (group !== undefined) {
      groups.add(group);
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
      count += group.items.length + (group.files?.length ?? 0);
    }
  }
  return count === selectedCount ? month : null;
}

/** The selection in the order shown: items' ids and files' keys. */
export function inOrder(model: TimelineModel, ids: ReadonlySet<number>): number[] {
  if (ids.size === 0) {
    return [];
  }
  return model.selectable.filter((id) => ids.has(id));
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
  const folder = query.folder ?? null;
  const albumKind = album?.kind ?? null;
  const albumId = album?.id ?? null;
  // A search by its value, so that a new object with the same filter fetches nothing again.
  const searchKey = query.search ? JSON.stringify(query.search) : null;

  useEffect(() => {
    const current = ++request.current;
    const albumRef: AlbumRef | null = albumKind === null || albumId === null ? null : { kind: albumKind, id: albumId };
    const search = searchKey === null ? null : (JSON.parse(searchKey) as SearchFilter);
    backend.timeline({ sort, order, show, album: albumRef, search, folder }).then(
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
  }, [backend, sort, order, show, albumKind, albumId, searchKey, folder, version]);

  return state;
}
