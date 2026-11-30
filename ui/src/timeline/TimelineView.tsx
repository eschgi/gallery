// A timeline with its top bar, its selection, its viewer and its slideshow: the home page, an album's page with the
// album's items, a search's results, and on the page Folders a folder's own items and files below its subfolders.
// One selection holds items, files that are no photo or video (by their keys, fileKey) and, on Folders, subfolders.

import {
  BookMinus,
  ChevronDown,
  Copy,
  Ellipsis,
  FolderInput,
  FolderOpen,
  FolderSearch,
  MonitorPlay,
  PencilLine,
  Trash,
  X,
} from "lucide-react";
import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { AlbumRef, AlbumSummary, FolderNode, SearchFilter, ShowFilter, Target, TimelineEntry } from "../api/types";
import { Popover } from "../components/Popover";
import { useDrag, type DragPayload, type DragPreview } from "../folders/drag";
import { useOperations } from "../folders/Operations";
import { folderTree, whereText } from "../folders/tree";
import { useI18n } from "../i18n/i18n";
import { rowHeightFor } from "../layout/justified";
import { Slideshow } from "../slideshow/Slideshow";
import {
  errorText,
  useBackend,
  useLibrary,
  useNavigation,
  useSettings,
  useToast,
  type FolderSelect,
} from "../state/app";
import {
  keepShown,
  NOTHING_SELECTED,
  selectAll,
  selectRange,
  toggleGroup,
  toggleItem,
  type Selection,
} from "../state/selection";
import { Viewer } from "../viewer/Viewer";
import { AlbumPicker } from "./AlbumPicker";
import { ShowControl, SizeControl, SortControl } from "./HeaderControls";
import {
  daysOf,
  entryOf,
  fileIdOf,
  fileKey,
  fileOf,
  inOrder,
  isFileKey,
  operandsOf,
  useTimelineModel,
  wholeMonthOf,
  type TimelineModel,
} from "./model";
import type { Pressed } from "./Cells";
import { TimelineGrid, type GridHandlers } from "./TimelineGrid";
import "./timeline.css";

/**
 * Lets the header's actions name themselves while they fit beside its title, and stand as icons named in their
 * tooltips when they do not: in a narrow window, in a long language, with one more action on an album's page. It marks
 * the header `data-compact` when the names do not fit (a folder's count gives way too), and `data-compact="more"` when
 * even then the bar is short, which leaves the menus Show and Sort their icons alone. It measures again whenever what
 * the header says changes and whenever its size does, from its widest each time.
 */
export function useCompactActions(header: HTMLElement | null) {
  useLayoutEffect(() => {
    if (!header) {
      return undefined;
    }
    // The actions never shrink: what does not fit either spills out of the header or squeezes its title, or the
    // parts of a title that shorten themselves (data-fit, a folder's way there) by what they cut off.
    const shortfall = () => {
      const title = header.querySelector<HTMLElement>(".selection-title, .page-title");
      let cut = 0;
      for (const part of header.querySelectorAll<HTMLElement>("[data-fit]")) {
        cut += Math.max(0, part.scrollWidth - part.clientWidth);
      }
      return Math.max(header.scrollWidth - header.clientWidth, title ? title.scrollWidth - title.clientWidth : 0, cut);
    };
    const fit = () => {
      header.removeAttribute("data-compact");
      if (shortfall() <= 1) {
        return;
      }
      header.setAttribute("data-compact", "");
      if (shortfall() > 1) {
        header.setAttribute("data-compact", "more");
      }
    };
    fit();
    // Its words and actions (the count, the day, the language, an album's own action), not the mark it is given.
    const changes = new MutationObserver(fit);
    changes.observe(header, { childList: true, subtree: true, characterData: true });
    const sizes = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(fit);
    sizes?.observe(header);
    return () => {
      changes.disconnect();
      sizes?.disconnect();
    };
  }, [header]);
}

function isTyping(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.isContentEditable || target.tagName === "INPUT" || target.tagName === "TEXTAREA");
}

/** A slideshow playing: its items as they were when it started, where it started, and whether the viewer gave way to it. */
interface Playing {
  entries: TimelineEntry[];
  start: number;
  fromViewer: boolean;
}

function playing(model: TimelineModel, ids: readonly number[], startId: number | null, fromViewer: boolean): Playing | null {
  const entries = ids.map((id) => entryOf(model, id)).filter((entry): entry is TimelineEntry => entry !== undefined);
  if (entries.length === 0) {
    return null;
  }
  const start = startId === null ? 0 : Math.max(0, entries.findIndex((entry) => entry[0] === startId));
  return { entries, start, fromViewer };
}

/** How many items and files a timeline shows, for its title. */
export interface Counted {
  items: number;
  files: number;
}

const NO_FOLDERS: readonly FolderNode[] = [];

/** What an album or a search shows of what Show says: photos, videos, or both. */
function itemShow(show: ShowFilter): ShowFilter {
  return show === "photos" || show === "videos" ? show : "all";
}

export function TimelineView({
  album,
  viewKey,
  title,
  backLabel,
  ownAlbum,
  empty,
  search = null,
  show: fixedShow,
  above,
  openItem = null,
  folder = null,
  subfolders = NO_FOLDERS,
  onOpenFolder,
  actions,
  initialSelection = null,
}: {
  album: AlbumRef | null;
  viewKey: string;
  /** The top bar's left side while nothing is selected. */
  title(counted: Counted | null): ReactNode;
  /** The viewer's way back. */
  backLabel: string;
  /** On an album of one's own: Remove from album. */
  ownAlbum?: AlbumSummary | null;
  /** What shows when there is nothing at all. */
  empty: ReactNode;
  /** Only the items a search found (the page of a search's results). */
  search?: SearchFilter | null;
  /** What shows, whatever the settings say; the header then offers no choice of its own. */
  show?: ShowFilter;
  /** What shows between the header and the items. */
  above?: ReactNode;
  /** The item the viewer opens on, once the timeline has it. */
  openItem?: number | null;
  /** On the page Folders: the folder shown, its subfolders above its items and files, and how one opens. */
  folder?: number | null;
  subfolders?: readonly FolderNode[];
  onOpenFolder?(folderId: number): void;
  /** The top bar's own actions while nothing is selected, before the controls. */
  actions?: ReactNode;
  /** What is selected once the timeline has it, and scrolled to: Show in Folders. */
  initialSelection?: FolderSelect | null;
}) {
  const backend = useBackend();
  const { t, f } = useI18n();
  const { settings, update } = useSettings();
  const library = useLibrary();
  const { navigate, scrollMemory } = useNavigation();
  const toast = useToast();
  const operations = useOperations();
  // An album and a search hold items alone: what Show says of other files is photos and videos to them.
  const itemsOnly = album !== null || search !== null;
  const showing = fixedShow ?? (itemsOnly ? itemShow(settings.show) : settings.show);
  const query = useMemo(
    () => ({ sort: settings.sort, order: settings.order, show: showing, album, search, folder }),
    [settings.sort, settings.order, showing, album, search, folder],
  );
  const { model, failed } = useTimelineModel(backend, query, library.itemsVersion);
  const [selection, setSelection] = useState<Selection>(NOTHING_SELECTED);
  const [folderSelection, setFolderSelection] = useState<Selection>(NOTHING_SELECTED);
  const lastClicked = useRef<number | null>(null);
  const [viewerId, setViewerId] = useState<number | null>(null);
  const [viewerIndex, setViewerIndex] = useState(0);
  const [slideshow, setSlideshow] = useState<Playing | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const modelRef = useRef(model);
  // What is selected, for a drag that starts on a tile (page Folders).
  const selectedRef = useRef({ selection, folderSelection });
  useLayoutEffect(() => {
    modelRef.current = model;
    selectedRef.current = { selection, folderSelection };
  });
  const memoryKey = `${viewKey}|${settings.sort}|${settings.order}|${showing}`;

  // A new timeline drops from the selection what it no longer shows; when the item in the viewer is gone, the next
  // one takes its place.
  const [shownModel, setShownModel] = useState(model);
  const [opened, setOpened] = useState<number | null>(null);
  const [toSelect, setToSelect] = useState(initialSelection);
  if (model && openItem !== null && opened !== openItem && model.position.has(openItem)) {
    setOpened(openItem);
    setViewerIndex(model.position.get(openItem) ?? 0);
    setViewerId(openItem);
  }
  if (model !== shownModel) {
    setShownModel(model);
    if (model) {
      setSelection((current) => keepShown(current, model.selectablePosition));
      if (viewerId !== null && !model.position.has(viewerId)) {
        setViewerId(model.order[Math.min(viewerIndex, model.order.length - 1)] ?? null);
      }
    }
  }
  // Show in Folders: what it shows selected, scrolled to, once the timeline has it.
  if (model && toSelect) {
    setToSelect(null);
    // Files by name, as the page From phone knows them, whatever their case.
    const names = new Set((toSelect.names ?? []).map((name) => name.toLowerCase()));
    const named =
      names.size === 0
        ? []
        : model.timeline.groups.flatMap((group) =>
            (group.files ?? []).filter((file) => names.has(file[2].toLowerCase())).map((file) => fileKey(file[0])),
          );
    const keys = [...(toSelect.items ?? []), ...(toSelect.files ?? []).map(fileKey), ...named].filter((key) =>
      model.selectablePosition.has(key),
    );
    if (keys.length > 0) {
      setSelection(new Set(keys));
      const first = inOrder(model, new Set(keys))[0];
      if (first !== undefined) {
        scrollMemory.set(memoryKey, { key: first, offset: 120 });
      }
    }
  }
  const subfolderIds = useMemo(() => new Set(subfolders.map((each) => each.id)), [subfolders]);
  const [shownFolders, setShownFolders] = useState(subfolderIds);
  if (shownFolders !== subfolderIds) {
    setShownFolders(subfolderIds);
    setFolderSelection((current) => keepShown(current, new Map([...subfolderIds].map((id) => [id, 0]))));
  }

  const fail = useCallback(
    (error: unknown) => toast.show({ message: errorText(t, error), tone: "error" }),
    [toast, t],
  );
  const openFolderRef = useRef(onOpenFolder);
  useLayoutEffect(() => {
    openFolderRef.current = onOpenFolder;
  });
  // On the page Folders a tile drags what is selected, or itself alone, which it then selects, as in Explorer.
  const drag = useDrag();
  const dragged = useRef<(pressed: Pressed) => DragPayload | null>(() => null);
  const draggedNow = (pressed: Pressed): DragPayload | null => {
    const current = modelRef.current;
    if (!current || folder === null || folder === undefined) {
      return null;
    }
    const chosen = selectedRef.current;
    const isChosen = "key" in pressed ? chosen.selection.has(pressed.key) : chosen.folderSelection.has(pressed.folder);
    let keys: number[];
    let folders: number[];
    if (isChosen) {
      keys = inOrder(current, chosen.selection);
      folders = subfolders.filter((each) => chosen.folderSelection.has(each.id)).map((each) => each.id);
    } else if ("key" in pressed) {
      keys = [pressed.key];
      folders = [];
      setSelection(new Set(keys));
      setFolderSelection(NOTHING_SELECTED);
      lastClicked.current = pressed.key;
    } else {
      keys = [];
      folders = [pressed.folder];
      setSelection(NOTHING_SELECTED);
      setFolderSelection(new Set(folders));
    }
    const previews: DragPreview[] = folders.map(() => ({ kind: "folder" }) as const);
    for (const key of keys) {
      if (previews.length >= 3) {
        break;
      }
      if (isFileKey(key)) {
        const file = fileOf(current, key);
        if (file) {
          previews.push({ kind: "file", name: file[2], fileKind: file[1] });
        }
      } else {
        const entry = entryOf(current, key);
        if (entry) {
          previews.push({ kind: "image", url: backend.thumbnailUrl(key, entry[5], "grid") });
        }
      }
    }
    return {
      selection: operandsOf(keys, folders),
      count: keys.length + folders.length,
      previews: previews.slice(0, 3),
      from: [folder],
    };
  };
  useLayoutEffect(() => {
    dragged.current = draggedNow;
  });

  const clear = useCallback(() => {
    setSelection(NOTHING_SELECTED);
    setFolderSelection(NOTHING_SELECTED);
    lastClicked.current = null;
  }, []);

  const handlers = useMemo<GridHandlers>(
    () => ({
      onToggleGroup: (ids) => {
        setSelection((current) => toggleGroup(current, ids));
        lastClicked.current = ids[0] ?? null;
      },
      onOpen: (id) => {
        setViewerIndex(modelRef.current?.position.get(id) ?? 0);
        setViewerId(id);
      },
      onSelect: (key, mode) => {
        const current = modelRef.current;
        if (!current) {
          return;
        }
        const from = lastClicked.current;
        if (mode === "only") {
          setSelection(new Set([key]));
          setFolderSelection(NOTHING_SELECTED);
        } else {
          setSelection((selected) =>
            mode === "range" && from !== null
              ? selectRange(selected, current.selectable, current.selectablePosition, from, key)
              : toggleItem(selected, key),
          );
        }
        lastClicked.current = key;
      },
      onOpenFile: (fileId) => {
        backend.openFile(fileId).catch(fail);
      },
      onShowFile: (fileId, folderId) => navigate({ page: "folders", folder: folderId, select: { files: [fileId] } }),
      onOpenFolder: (folderId) => openFolderRef.current?.(folderId),
      onSelectFolder: (folderId, mode) => {
        if (mode === "only") {
          setSelection(NOTHING_SELECTED);
          setFolderSelection(new Set([folderId]));
          lastClicked.current = null;
        } else {
          setFolderSelection((current) => toggleItem(current, folderId));
        }
      },
      onClearSelection: clear,
      onPress: drag ? (event, pressed) => drag.press(event, () => dragged.current(pressed)) : undefined,
    }),
    [backend, clear, drag, fail, navigate],
  );

  const selectedKeys = useMemo(() => (model ? inOrder(model, selection) : []), [model, selection]);
  const selectedItems = useMemo(() => selectedKeys.filter((key) => !isFileKey(key)), [selectedKeys]);
  const selectedFolders = useMemo(
    () => subfolders.filter((each) => folderSelection.has(each.id)).map((each) => each.id),
    [subfolders, folderSelection],
  );
  const operands = useMemo(() => operandsOf(selectedKeys, selectedFolders), [selectedKeys, selectedFolders]);
  const selectedCount = selectedKeys.length + selectedFolders.length;
  const onlyItems = selectedItems.length > 0 && selectedItems.length === selectedCount;
  const days = useMemo(() => (model ? daysOf(model, selection) : []), [model, selection]);
  const month = useMemo(
    () => (model ? wholeMonthOf(model, days, selectedKeys.length) : null),
    [model, days, selectedKeys.length],
  );
  const tree = useMemo(() => folderTree(library.tree), [library.tree]);
  // Where each file is, below its tile; on the page Folders the folder is the page's.
  const whereOf = useMemo(() => (folder === null ? (id: number) => whereText(tree, id) : null), [folder, tree]);

  /** Plays items as a slideshow; from the viewer it takes the viewer's place, which comes back when it ends. */
  const startSlideshow = (ids: readonly number[], startId: number | null, fromViewer: boolean) => {
    const show = model ? playing(model, ids, startId, fromViewer) : null;
    if (show) {
      if (fromViewer) {
        setViewerId(null);
      }
      setSlideshow(show);
    }
  };
  const endSlideshow = (lastId: number) => {
    const fromViewer = slideshow?.fromViewer ?? false;
    setSlideshow(null);
    if (fromViewer && model?.position.has(lastId)) {
      setViewerIndex(model.position.get(lastId) ?? 0);
      setViewerId(lastId);
    }
  };

  /** What a single thing selected is to Rename…, with its name: a file's from the timeline, an item's asked for. */
  const renameOne = () => {
    const [key] = selectedKeys;
    const [folderId] = selectedFolders;
    if (folderId !== undefined && key === undefined) {
      const node = subfolders.find((each) => each.id === folderId);
      if (node) {
        operations.ask({ kind: "rename", target: { kind: "folder", id: folderId }, name: node.name, onDone: clear });
      }
      return;
    }
    if (key === undefined || !model) {
      return;
    }
    const file = isFileKey(key) ? fileOf(model, key) : undefined;
    if (file) {
      operations.ask({ kind: "rename", target: { kind: "file", id: file[0] }, name: file[2], onDone: clear });
      return;
    }
    backend.itemDetails(key).then((details) => {
      const target: Target = { kind: "item", id: key };
      operations.ask({ kind: "rename", target, name: details.fileName, onDone: clear });
    }, fail);
  };

  /** The first thing selected, in Folders (its folder, it selected) or in Explorer. */
  const showFirst = (where: "folders" | "explorer") => {
    setMoreOpen(false);
    const [key] = selectedKeys;
    if (key === undefined) {
      const [folderId] = selectedFolders;
      if (folderId !== undefined && where === "explorer") {
        backend.revealFolder(folderId).catch(fail);
      }
      return;
    }
    if (isFileKey(key)) {
      const file = model ? fileOf(model, key) : undefined;
      if (where === "explorer") {
        backend.revealFile(fileIdOf(key)).catch(fail);
      } else if (file) {
        navigate({ page: "folders", folder: file[6], select: { files: [file[0]] } });
      }
      return;
    }
    if (where === "explorer") {
      backend.revealInExplorer(key).catch(fail);
    } else {
      backend.itemDetails(key).then((details) => {
        navigate({ page: "folders", folder: details.folderId, select: { items: [key] } });
      }, fail);
    }
  };

  // The keys of the timeline; the viewer has its own while it is open.
  const resize = useEffectEvent((step: number) => {
    const next = Math.min(5, Math.max(1, settings.thumbnailSize + step));
    if (next !== settings.thumbnailSize) {
      update({ thumbnailSize: next });
    }
  });
  const onKey = useEffectEvent((event: KeyboardEvent) => {
    if (isTyping(event.target) || document.querySelector(".dialog-backdrop")) {
      return;
    }
    const ctrl = event.ctrlKey || event.metaKey;
    if (ctrl && (event.key === "a" || event.key === "A")) {
      if (model) {
        setSelection(selectAll(model.selectable));
        setFolderSelection(selectAll([...subfolderIds]));
      }
    } else if (event.key === "Escape" && selectedCount > 0) {
      clear();
    } else if (event.key === "Delete" && selectedCount > 0) {
      operations.ask({ kind: "recycle", selection: operands, onDone: clear });
    } else if (ctrl && (event.key === "+" || event.key === "=")) {
      resize(1);
    } else if (ctrl && event.key === "-") {
      resize(-1);
    } else {
      return;
    }
    event.preventDefault();
  });
  // The viewer and the slideshow have keys of their own.
  const keysElsewhere = viewerId !== null || slideshow !== null;
  useEffect(() => {
    if (keysElsewhere) {
      return undefined;
    }
    let wheelSum = 0;
    const key = (event: KeyboardEvent) => onKey(event);
    const wheel = (event: WheelEvent) => {
      if (!event.ctrlKey) {
        return;
      }
      event.preventDefault();
      wheelSum += event.deltaY;
      if (Math.abs(wheelSum) >= 60) {
        resize(wheelSum < 0 ? 1 : -1);
        wheelSum = 0;
      }
    };
    window.addEventListener("keydown", key);
    window.addEventListener("wheel", wheel, { passive: false });
    return () => {
      window.removeEventListener("keydown", key);
      window.removeEventListener("wheel", wheel);
    };
  }, [keysElsewhere]);

  const [currentYear] = useState(() => new Date().getFullYear());
  // A new album is named after what is selected: a day, a whole month, or the days from the first to the last.
  let suggestedName = t.untitledAlbum;
  let selectionFrom: string | null = null;
  if (month) {
    suggestedName = f.monthHeading(month);
    selectionFrom = t.fromMonth(f.month(month));
  } else if (days.length === 1) {
    suggestedName = f.dateLong(days[0]!);
    selectionFrom = t.fromDay(f.dayInSentence(days[0]!, currentYear));
  } else if (days.length > 1) {
    suggestedName = f.dayRange(days[0]!, days[days.length - 1]!);
    selectionFrom = t.fromDays(days.length);
  }
  const [headerBar, setHeaderBar] = useState<HTMLElement | null>(null);
  useCompactActions(headerBar);

  const button = "btn btn-ghost btn-collapsible";
  const header =
    selectedCount > 0 ? (
      <header ref={setHeaderBar} className="page-header page-header-selecting">
        <button type="button" className="icon-btn" aria-label={t.clearSelection} title={t.clearSelection} onClick={clear}>
          <X size={20} strokeWidth={2} aria-hidden />
        </button>
        <div className="selection-title">
          <span className="selection-count">{t.selected(selectedCount)}</span>
          {selectionFrom && <span className="selection-from">{selectionFrom}</span>}
        </div>
        <div className="page-controls">
          {onlyItems && (
            <>
              <AlbumPicker
                itemIds={selectedItems}
                suggestedName={suggestedName}
                onAdded={clear}
                trigger={(open, toggle) => (
                  <button type="button" className="btn btn-primary" aria-expanded={open} onClick={toggle}>
                    {t.addToAlbum}
                    <ChevronDown size={16} strokeWidth={2.25} aria-hidden />
                  </button>
                )}
              />
              <button
                type="button"
                className={button}
                title={t.slideshow}
                onClick={() => startSlideshow(selectedItems, null, false)}
              >
                <MonitorPlay size={18} strokeWidth={2} aria-hidden />
                <span className="btn-label">{t.slideshow}</span>
              </button>
              {ownAlbum && (
                <button
                  type="button"
                  className={button}
                  title={t.removeFromAlbum}
                  onClick={() => {
                    const ids = selectedItems;
                    backend.removeFromAlbum(ownAlbum.id, ids).then(() => {
                      toast.show({ message: t.removedFrom(ids.length, ownAlbum.name) });
                      clear();
                      library.itemsChanged();
                      library.reloadAlbums();
                    }, fail);
                  }}
                >
                  <BookMinus size={18} strokeWidth={2} aria-hidden />
                  <span className="btn-label">{t.removeFromAlbum}</span>
                </button>
              )}
              <span className="page-controls-divider" aria-hidden />
            </>
          )}
          <button
            type="button"
            className={button}
            title={t.copyTo}
            onClick={() => operations.ask({ kind: "copy", selection: operands, onDone: clear })}
          >
            <Copy size={18} strokeWidth={2} aria-hidden />
            <span className="btn-label">{t.copyTo}</span>
          </button>
          <button
            type="button"
            className={button}
            title={t.moveTo}
            onClick={() => operations.ask({ kind: "move", selection: operands, onDone: clear })}
          >
            <FolderInput size={18} strokeWidth={2} aria-hidden />
            <span className="btn-label">{t.moveTo}</span>
          </button>
          {selectedCount === 1 && (
            <button type="button" className={button} title={t.renameEllipsis} onClick={renameOne}>
              <PencilLine size={18} strokeWidth={2} aria-hidden />
              <span className="btn-label">{t.renameEllipsis}</span>
            </button>
          )}
          <button
            type="button"
            className={button}
            title={t.moveToRecycleBin}
            onClick={() => operations.ask({ kind: "recycle", selection: operands, onDone: clear })}
          >
            <Trash size={18} strokeWidth={2} aria-hidden />
            <span className="btn-label">{t.moveToRecycleBin}</span>
          </button>
          <Popover
            open={moreOpen}
            onClose={() => setMoreOpen(false)}
            label={t.moreActions}
            trigger={
              <button
                type="button"
                className="icon-btn"
                aria-label={t.moreActions}
                title={t.moreActions}
                aria-haspopup="menu"
                aria-expanded={moreOpen}
                onClick={() => setMoreOpen((value) => !value)}
              >
                <Ellipsis size={19} strokeWidth={2} aria-hidden />
              </button>
            }
          >
            <div role="menu" aria-label={t.moreActions}>
              {folder === null && selectedKeys.length > 0 && (
                <button type="button" role="menuitem" className="menu-item" onClick={() => showFirst("folders")}>
                  <span className="menu-check">
                    <FolderSearch size={16} strokeWidth={2} aria-hidden />
                  </span>
                  <span className="menu-label">{t.showInFolders}</span>
                </button>
              )}
              <button type="button" role="menuitem" className="menu-item" onClick={() => showFirst("explorer")}>
                <span className="menu-check">
                  <FolderOpen size={16} strokeWidth={2} aria-hidden />
                </span>
                <span className="menu-label">{t.showInExplorer}</span>
              </button>
            </div>
          </Popover>
        </div>
      </header>
    ) : (
      <header ref={setHeaderBar} className="page-header">
        <div className="page-title">
          {title(model ? { items: model.timeline.total, files: model.timeline.files ?? 0 } : null)}
        </div>
        <div className="page-controls">
          {actions}
          {model && model.order.length > 0 && (
            <button
              type="button"
              className={button}
              title={t.slideshow}
              onClick={() => startSlideshow(model.order, null, false)}
            >
              <MonitorPlay size={18} strokeWidth={2} aria-hidden />
              <span className="btn-label">{t.slideshow}</span>
            </button>
          )}
          {fixedShow === undefined && (
            <ShowControl value={showing} counts={model?.timeline.counts ?? null} itemsOnly={itemsOnly} />
          )}
          <SortControl />
          <SizeControl />
        </div>
      </header>
    );

  let body: ReactNode = null;
  if (model && (model.selectable.length > 0 || subfolders.length > 0)) {
    body = (
      <TimelineGrid
        key={memoryKey}
        model={model}
        rowHeight={rowHeightFor(settings.thumbnailSize)}
        groupBy={settings.groupBy}
        selection={selection}
        memoryKey={memoryKey}
        handlers={handlers}
        folders={subfolders}
        folderSelection={folderSelection}
        whereOf={whereOf}
      />
    );
  } else if (model) {
    body =
      showing !== "all" && fixedShow === undefined ? (
        <div className="empty">
          <h2>{t.nothingToShow[showing]}</h2>
        </div>
      ) : (
        empty
      );
  } else if (failed) {
    body = (
      <div className="empty">
        <h2>{errorText(t, failed)}</h2>
      </div>
    );
  }

  return (
    <section className="timeline" aria-busy={!model || undefined}>
      {header}
      {above}
      {body}
      {viewerId !== null && model && model.position.has(viewerId) && (
        <Viewer
          model={model}
          itemId={viewerId}
          backLabel={backLabel}
          onNavigate={(id) => {
            setViewerIndex(model.position.get(id) ?? 0);
            setViewerId(id);
          }}
          onClose={() => setViewerId(null)}
          onAsk={operations.ask}
          onAdded={() => undefined}
          onSlideshow={(id) => startSlideshow(model.order, id, true)}
        />
      )}
      {slideshow && <Slideshow entries={slideshow.entries} start={slideshow.start} onClose={endSlideshow} />}
      {operations.dialogs}
    </section>
  );
}
