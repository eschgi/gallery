// What Gallery's menu offers for a folder, on a row of the tree or a subfolder's tile: open it, make a folder in it,
// show it in Explorer, copy it, move it, rename it, copy its path and move it to the Recycle Bin. A library folder is
// neither copied from here, moved, renamed nor recycled: its menu removes it from the library instead.

import { Copy, FolderInput, FolderOpen, FolderPlus, FolderSearch, Link, PencilLine, Trash, X } from "lucide-react";
import type { FolderNode } from "../api/types";
import type { MenuEntry } from "../components/ContextMenu";
import type { Dictionary } from "../i18n/en";
import type { Operations } from "./Operations";

export interface FolderMenuActions {
  open(): void;
  reveal(): void;
  copyPath(): void;
  /** A library folder leaves the library, after a question. */
  removeFromLibrary?(): void;
  /** What is done once it is copied, moved, renamed or recycled: the selection clears. */
  onDone?(): void;
}

export function folderMenuEntries(
  t: Dictionary,
  node: FolderNode,
  operations: Operations,
  actions: FolderMenuActions,
): MenuEntry[] {
  const head: MenuEntry[] = [
    {
      label: t.open,
      icon: <FolderOpen size={16} strokeWidth={2} />,
      keys: t.keyNames.enter,
      strong: true,
      run: actions.open,
    },
    {
      label: t.newFolderInIt,
      icon: <FolderPlus size={16} strokeWidth={2} />,
      run: () => operations.ask({ kind: "newFolder", parent: node }),
    },
    { label: t.showInExplorer, icon: <FolderSearch size={16} strokeWidth={2} />, run: actions.reveal },
    "divider",
  ];
  const copyPath: MenuEntry = {
    label: t.copyPath,
    icon: <Link size={16} strokeWidth={2} />,
    keys: t.keyNames.copyPath,
    run: actions.copyPath,
  };
  if (node.parentId === null) {
    return [
      ...head,
      copyPath,
      "divider",
      { label: t.removeFromLibrary, icon: <X size={16} strokeWidth={2} />, run: actions.removeFromLibrary },
    ];
  }
  const selection = { folders: [node.id] };
  const onDone = actions.onDone;
  return [
    ...head,
    {
      label: t.copyTo,
      icon: <Copy size={16} strokeWidth={2} />,
      run: () => operations.ask({ kind: "copy", selection, onDone }),
    },
    {
      label: t.moveTo,
      icon: <FolderInput size={16} strokeWidth={2} />,
      run: () => operations.ask({ kind: "move", selection, onDone }),
    },
    {
      label: t.renameEllipsis,
      icon: <PencilLine size={16} strokeWidth={2} />,
      keys: "F2",
      run: () =>
        operations.ask({
          kind: "rename",
          target: { kind: "folder", id: node.id },
          name: node.name,
          onDone: onDone && (() => onDone()),
        }),
    },
    copyPath,
    "divider",
    {
      label: t.moveToRecycleBin,
      icon: <Trash size={16} strokeWidth={2} />,
      keys: t.keyNames.delete,
      run: () => operations.ask({ kind: "recycle", selection, onDone }),
    },
  ];
}
