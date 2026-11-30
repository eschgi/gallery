// Tiles of one size in the timeline's grid: a file that is no photo or video (its first page where Windows draws one,
// else its kind's icon, its name and its facts), an item where items and files share one grid (sorted by name or
// size), and a subfolder at the head of the page Folders. Every tile, and a photo's in the rows of a day too, goes as in
// Explorer: a click selects it, a double-click or Enter opens it.

import { Check, Folder, Play } from "lucide-react";
import { memo, useState, type KeyboardEvent, type MouseEvent, type PointerEvent } from "react";
import type { FolderNode, TimelineEntry, TimelineFile } from "../api/types";
import { countsHere } from "../components/doubleClick";
import { FileKindIcon, typeLabel } from "../files/kinds";
import { useI18n } from "../i18n/i18n";
import { useBackend } from "../state/app";
import { fileKey, kindOf } from "./model";

/** How a click selects: the tile alone; with Ctrl one more or one less; with Shift everything up to it. */
export type SelectMode = "only" | "toggle" | "range";

/** A click as in Explorer: it alone, Ctrl toggles, Shift a range. */
export function selectModeOf(event: MouseEvent): SelectMode {
  if (event.shiftKey) {
    return "range";
  }
  return event.ctrlKey || event.metaKey ? "toggle" : "only";
}

/** Keeps a Shift-click and a double-click from selecting the page's text. */
export function noTextSelection(event: MouseEvent) {
  if (event.shiftKey || event.detail > 1) {
    event.preventDefault();
  }
}

/** A tile's handlers to open it: a double-click where both of its clicks were, and Enter. */
export function opener(open: () => void) {
  return {
    onDoubleClick: (event: MouseEvent) => {
      if (countsHere(event)) {
        open();
      }
    },
    onKeyDown: (event: KeyboardEvent) => {
      if (event.key === "Enter") {
        event.preventDefault();
        open();
      }
    },
  };
}

/** What a pointer was pressed on: an item or a file by its key (fileKey), or a subfolder. */
export type Pressed = { key: number } | { folder: number };

/** What a tile of the grid does: the grid's handlers, which a tile calls with its own key. */
export interface CellHandlers {
  /** A pointer pressed on a tile, which may drag it (on the page Folders). */
  onPress?(event: PointerEvent, pressed: Pressed): void;
  /** Selects an item by its id or a file by its key (fileKey): it alone, one more or one less, or a range up to it. */
  onSelect(key: number, mode: SelectMode): void;
  onOpen(itemId: number): void;
  onOpenFile(fileId: number): void;
  /** The page Folders at the folder a file is in, the file selected. */
  onShowFile(fileId: number, folderId: number): void;
  onOpenFolder(folderId: number): void;
  /** Selects a subfolder alone, or one more or one less. */
  onSelectFolder(folderId: number, mode: "only" | "toggle"): void;
}

interface Box {
  top: number;
  left: number;
  width: number;
  height: number;
  previewHeight: number;
  selected: boolean;
  selecting: boolean;
  handlers: CellHandlers;
}

function Pick({ selected, label, onPick }: { selected: boolean; label: string; onPick(event: MouseEvent): void }) {
  return (
    <button
      type="button"
      className="cell-check"
      aria-pressed={selected}
      aria-label={label}
      title={label}
      onClick={onPick}
      onMouseDown={noTextSelection}
    >
      <Check size={13} strokeWidth={3} aria-hidden />
    </button>
  );
}

/** A click selects a file, Ctrl one more, Shift a range; a double-click, or Enter, opens it in its own program. */
export const FileTile = memo(function FileTile({
  file,
  timed,
  where,
  top,
  left,
  width,
  height,
  previewHeight,
  selected,
  selecting,
  handlers,
}: Box & {
  file: TimelineFile;
  /** Its time beside its facts: in a day, not in one grid by name or size. */
  timed: boolean;
  /** The folder it is in, `From phone` or `Photos › 2026`, which a click shows in Folders; null on the page Folders. */
  where: string | null;
}) {
  const backend = useBackend();
  const { t, f } = useI18n();
  const [id, kind, name, sizeBytes, minuteOfDay, stamp, folderId] = file;
  const url = backend.fileThumbnailUrl(id, stamp, "grid");
  const [failed, setFailed] = useState(false);
  const type = typeLabel(t, name, kind);
  const select = (event: MouseEvent) => {
    if (countsHere(event)) {
      handlers.onSelect(fileKey(id), selectModeOf(event));
    }
  };
  const check = (event: MouseEvent) => handlers.onSelect(fileKey(id), event.shiftKey ? "range" : "toggle");
  return (
    <div
      className="cell"
      data-selected={selected || undefined}
      data-selecting={selecting || undefined}
      data-where={where !== null || undefined}
      style={{ top, left, width, height }}
    >
      <button
        type="button"
        className="cell-open"
        title={name}
        aria-pressed={selected}
        onClick={select}
        onMouseDown={noTextSelection}
        onPointerDown={(event) => handlers.onPress?.(event, { key: fileKey(id) })}
        {...opener(() => handlers.onOpenFile(id))}
      >
        <span className="cell-preview" style={{ height: previewHeight }}>
          {url && !failed ? (
            <img src={url} alt="" loading="lazy" draggable={false} onError={() => setFailed(true)} />
          ) : (
            <FileKindIcon name={name} kind={kind} size={34} />
          )}
        </span>
        <span className="cell-name">{name}</span>
        <span className="cell-meta">
          {timed ? t.fileMeta(type, f.bytes(sizeBytes), f.minuteOfDay(minuteOfDay)) : t.fileFacts(type, f.bytes(sizeBytes))}
        </span>
      </button>
      {where !== null && (
        <button
          type="button"
          className="cell-where"
          aria-label={t.showWhereInFolders(where)}
          title={t.showWhereInFolders(where)}
          onClick={() => handlers.onShowFile(id, folderId)}
        >
          <Folder size={12} strokeWidth={2} aria-hidden />
          <span>{where}</span>
        </button>
      )}
      <Pick selected={selected} label={selected ? t.deselectFile(name) : t.selectFile(name)} onPick={check} />
    </div>
  );
});

/** An item among files in one grid, named as a file is: a click selects it, a double-click opens it in the viewer. */
export const ItemCell = memo(function ItemCell({
  entry,
  name,
  sizeBytes,
  top,
  left,
  width,
  height,
  previewHeight,
  selected,
  selecting,
  handlers,
}: Box & { entry: TimelineEntry; name: string; sizeBytes: number }) {
  const backend = useBackend();
  const { t, f } = useI18n();
  const [failed, setFailed] = useState(false);
  const [id, , kindCode, durationMs, minuteOfDay, stamp] = entry;
  const kind = kindOf(entry);
  const time = f.minuteOfDay(minuteOfDay);
  return (
    <div
      className="cell"
      data-selected={selected || undefined}
      data-selecting={selecting || undefined}
      style={{ top, left, width, height }}
    >
      <button
        type="button"
        className="cell-open"
        title={name}
        aria-pressed={selected}
        onClick={(event) => {
          if (countsHere(event)) {
            handlers.onSelect(id, selectModeOf(event));
          }
        }}
        onMouseDown={noTextSelection}
        onPointerDown={(event) => handlers.onPress?.(event, { key: id })}
        {...opener(() => handlers.onOpen(id))}
      >
        <span className="cell-preview" data-picture="" style={{ height: previewHeight }}>
          {!failed && (
            <img
              src={backend.thumbnailUrl(id, stamp, "grid")}
              alt=""
              decoding="async"
              draggable={false}
              onError={() => setFailed(true)}
            />
          )}
          {kindCode === 1 && (
            <span className="tile-video">
              <Play size={11} strokeWidth={2.5} fill="currentColor" aria-hidden />
              {f.duration(durationMs)}
            </span>
          )}
        </span>
        <span className="cell-name">{name}</span>
        <span className="cell-meta">{t.fileFacts(t.fileKinds[kind], f.bytes(sizeBytes))}</span>
      </button>
      <Pick
        selected={selected}
        label={selected ? t.deselectItem(kind, time) : t.selectItem(kind, time)}
        onPick={(event) => handlers.onSelect(id, event.shiftKey ? "range" : "toggle")}
      />
    </div>
  );
});

/** A subfolder on the page Folders: a click selects it, its circle one more; a double-click, or Enter, opens it. */
export const FolderTile = memo(function FolderTile({
  folder,
  drop,
  onItsWay,
  top,
  left,
  width,
  height,
  previewHeight,
  selected,
  selecting,
  handlers,
}: Box & {
  folder: FolderNode;
  /** Whether what is dragged over it would go into it. */
  drop: "ok" | "no" | undefined;
  /** How far it is on its way to another drive, while it is. */
  onItsWay: number | undefined;
}) {
  const { t, f } = useI18n();
  return (
    <div
      className="cell"
      data-selected={selected || undefined}
      data-selecting={selecting || undefined}
      data-drop-folder={folder.id}
      data-drop-place="tile"
      data-drop={drop}
      data-on-the-way={onItsWay !== undefined || undefined}
      style={{ top, left, width, height }}
    >
      <button
        type="button"
        className="cell-open"
        title={folder.name}
        aria-pressed={selected}
        onClick={(event) => {
          if (countsHere(event)) {
            handlers.onSelectFolder(folder.id, event.ctrlKey || event.metaKey || event.shiftKey ? "toggle" : "only");
          }
        }}
        onMouseDown={noTextSelection}
        onPointerDown={(event) => handlers.onPress?.(event, { folder: folder.id })}
        {...opener(() => handlers.onOpenFolder(folder.id))}
      >
        <span className="cell-preview" data-folder="" style={{ height: previewHeight }}>
          <Folder size={46} strokeWidth={1.3} aria-hidden />
        </span>
        <span className="cell-name" data-one-line="">
          {folder.name}
        </span>
        <span className="cell-meta">
          {onItsWay !== undefined ? t.transferOnTheWay(f.percent(onItsWay)) : t.folderTileMeta(folder.items, folder.files)}
        </span>
      </button>
      <Pick
        selected={selected}
        label={selected ? t.deselectFolder(folder.name) : t.selectFolder(folder.name)}
        onPick={() => handlers.onSelectFolder(folder.id, "toggle")}
      />
    </div>
  );
});
