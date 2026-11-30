import { describe, expect, it } from "vitest";
import type { FolderNode } from "../api/types";
import { verdictOf, type DragPayload } from "./drag";
import { folderTree } from "./tree";

const node = (id: number, name: string, parentId: number | null): FolderNode => ({
  id,
  libraryFolderId: 1,
  parentId,
  name,
  path: name,
  items: 0,
  files: 0,
});

// Pictures › Trips › Rome, and Pictures › Garden.
const tree = folderTree([node(1, "Pictures", null), node(2, "Trips", 1), node(3, "Rome", 2), node(4, "Garden", 1)]);
const folder = (id: number) => tree.byId.get(id)!;
const dragged = (selection: DragPayload["selection"], from: number): DragPayload => ({
  selection,
  count: 1,
  previews: [],
  from: [from],
});

describe("what a drop onto a folder does", () => {
  it("moves, or copies with Ctrl", () => {
    const trips = dragged({ folders: [2] }, 1);
    expect(verdictOf(trips, folder(4), tree, false)).toBe("move");
    expect(verdictOf(trips, folder(4), tree, true)).toBe("copy");
  });

  it("puts a folder neither into itself nor below it", () => {
    const trips = dragged({ folders: [2] }, 1);
    expect(verdictOf(trips, folder(2), tree, false)).toBe("itself");
    expect(verdictOf(trips, folder(3), tree, true)).toBe("itself");
  });

  it("does nothing where it already is, but a copy goes there numbered", () => {
    const photos = dragged({ items: [7, 8] }, 3);
    expect(verdictOf(photos, folder(3), tree, false)).toBe("here");
    expect(verdictOf(photos, folder(3), tree, true)).toBe("copy");
  });
});
