// The library's folders as a tree, from the flat list the core gives (each library folder before those below it): for
// the page Folders, the dialog of Copy to… and Move to…, and where a file is.

import type { FolderNode, Selection } from "../api/types";

export interface FolderTree {
  byId: ReadonlyMap<number, FolderNode>;
  /** A folder's subfolders by its id, in the order given; the library folders under null. */
  children: ReadonlyMap<number | null, readonly FolderNode[]>;
}

export const EMPTY_TREE: FolderTree = { byId: new Map(), children: new Map() };

export function folderTree(nodes: readonly FolderNode[]): FolderTree {
  const byId = new Map<number, FolderNode>();
  const children = new Map<number | null, FolderNode[]>();
  for (const node of nodes) {
    byId.set(node.id, node);
  }
  for (const node of nodes) {
    // A folder whose parent is not listed stands at the top, as a library folder does.
    const parent = node.parentId !== null && byId.has(node.parentId) ? node.parentId : null;
    const list = children.get(parent) ?? [];
    list.push(node);
    children.set(parent, list);
  }
  return { byId, children };
}

/** The folders from its library folder down to a folder, itself last. */
export function crumbsOf(tree: FolderTree, id: number): FolderNode[] {
  const crumbs: FolderNode[] = [];
  let node = tree.byId.get(id);
  while (node && crumbs.length < 256) {
    crumbs.unshift(node);
    node = node.parentId === null ? undefined : tree.byId.get(node.parentId);
  }
  return crumbs;
}

/** Where a folder is, as its names from its library folder down: `Photos › 2026 › Alps weekend`. */
export function whereText(tree: FolderTree, id: number): string {
  return crumbsOf(tree, id)
    .map((node) => node.name)
    .join(" › ");
}

/** Whether a folder is the other, or below it. */
export function isWithin(tree: FolderTree, id: number, ancestorId: number): boolean {
  return crumbsOf(tree, id).some((node) => node.id === ancestorId);
}

/** How many items, files and folders a selection holds. */
export function countsOf(selection: Selection): { items: number; files: number; folders: number } {
  return {
    items: selection.items?.length ?? 0,
    files: selection.files?.length ?? 0,
    folders: selection.folders?.length ?? 0,
  };
}

const RESERVED = new Set([
  "con", "prn", "aux", "nul",
  "com1", "com2", "com3", "com4", "com5", "com6", "com7", "com8", "com9",
  "lpt1", "lpt2", "lpt3", "lpt4", "lpt5", "lpt6", "lpt7", "lpt8", "lpt9",
]);

/** Whether Windows takes a name for a file or a folder, as the core checks it (`operations::valid_name`). */
export function validName(name: string): boolean {
  const stem = (name.split(".")[0] ?? "").trimEnd().toLowerCase();
  return (
    name.trim() !== "" &&
    new TextEncoder().encode(name).length <= 255 &&
    name !== "." &&
    name !== ".." &&
    !name.endsWith(".") &&
    !name.endsWith(" ") &&
    !name.startsWith(" ") &&
    // oxlint-disable-next-line no-control-regex -- control characters are what Windows refuses
    !/[<>:"/\\|?*\u0000-\u001f\u007f]/.test(name) &&
    !RESERVED.has(stem)
  );
}
