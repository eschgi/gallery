// Drag and drop on the page Folders. What is selected, or the tile pressed, or a folder's row in the tree, dragged onto
// a folder (a row of the tree, a subfolder's tile, or the folder shown) moves there, is copied there, or a menu asks
// which, as Settings › Clicks and selection says; with Ctrl it is copied and with Shift moved, whatever is set. Beside
// the pointer: what goes, how many, and what a drop does there. A folder never goes into itself or below it, a library
// folder stays where it is (it cannot be dragged), and moved where it already is, nothing happens. Held over a closed
// folder of the tree for a moment, it opens; near the edge of the tree or of the grid they scroll; Esc cancels. Files
// and folders dragged from Explorer are copied or moved into the folder they are dropped on, or a menu asks, as set.
//
// Dragging is the pointer's, not the browser's: the WebView's own drag and drop is the window's on Windows, which
// gives Shoebox the files dragged from Explorer. Its state is a small store, so that only the ghost follows the pointer
// and the page draws again only when the folder under it changes.

import { Ban, Copy, Folder, FolderInput, Plus } from "lucide-react";
import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import type { ExplorerDrag } from "../api/backend";
import type { ClickSettings, DragMode, DropMode, FileKind, FolderNode, Selection } from "../api/types";
import { dragAct, EXPLORER_CLICKS } from "../clicks/clicks";
import { ContextMenu, type MenuPoint } from "../components/ContextMenu";
import { FileKindIcon } from "../files/kinds";
import { useI18n } from "../i18n/i18n";
import { swallowClick } from "../clicks/press";
import { useBackend, useSettings } from "../state/app";
import { EMPTY_TREE, isWithin, type FolderTree } from "./tree";
import "./folders.css";

/** How far the pointer goes, pressed, before it drags rather than clicks. */
const DRAG_AFTER_PX = 6;
/** How long the pointer rests on a closed folder of the tree before it opens. */
const OPEN_AFTER_MS = 700;
/** How near the edge of the tree or of the grid the pointer makes it scroll, and how fast at the edge. */
const SCROLL_EDGE_PX = 40;
const SCROLL_SPEED_PX = 18;

export type DragPreview =
  | { kind: "image"; url: string }
  | { kind: "file"; name: string; fileKind: FileKind }
  | { kind: "folder" };

/** What is dragged. */
export interface DragPayload {
  selection: Selection;
  /** How many items, files and folders. */
  count: number;
  /** The name of the one thing dragged; null for several. */
  name: string | null;
  /** Up to three, for the ghost. */
  previews: readonly DragPreview[];
  /** The folder each comes from: where a drop changes nothing. */
  from: readonly number[];
}

/** What a drop onto the folder under the pointer would do: move, copy, ask which, or nothing. */
export type Verdict = "move" | "copy" | "ask" | "itself" | "here";

/** The keys held while dragging. */
interface Keys {
  ctrl: boolean;
  shift: boolean;
}

/** Where a folder is dropped on: a row of the tree, a subfolder's tile, or the folder shown (`data-drop-place`). */
export type DropPlace = "tree" | "tile" | "shown";

interface DragState {
  /** What is dragged in Shoebox, where the pointer is, and the keys held. */
  inApp: { payload: DragPayload; x: number; y: number; keys: Keys } | null;
  /** Files and folders dragged from Explorer over the window. */
  explorer: { x: number; y: number; count: number } | null;
  /** The folder under the pointer, where, and what a drop onto it does. */
  target: { folder: FolderNode; place: DropPlace; verdict: Verdict } | null;
}

const IDLE: DragState = { inApp: null, explorer: null, target: null };

/** What a drop onto a folder does, set to move, copy or ask: a folder never goes into itself, and dropped where it is
 * other than to copy, nothing happens. */
export function verdictOf(
  payload: DragPayload,
  target: FolderNode,
  tree: FolderTree,
  act: "move" | "copy" | "ask",
): Verdict {
  if ((payload.selection.folders ?? []).some((folder) => isWithin(tree, target.id, folder))) {
    return "itself";
  }
  if (act !== "copy" && payload.from.length > 0 && payload.from.every((parent) => parent === target.id)) {
    return "here";
  }
  return act;
}

/** Which key held changes what a drop does, as set: Ctrl to copy, Shift to move; null when none does. */
function keyHeld(mode: DragMode, keys: Keys): "ctrl" | "shift" | null {
  if (keys.ctrl) {
    return mode === "copy" ? null : "ctrl";
  }
  if (keys.shift) {
    return mode === "move" ? null : "shift";
  }
  return null;
}

class DragStore {
  state: DragState = IDLE;
  private listeners = new Set<() => void>();
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  set(change: Partial<DragState>) {
    this.state = { ...this.state, ...change };
    for (const listener of this.listeners) {
      listener();
    }
  }
}

interface Drag {
  store: DragStore;
  /** A pointer pressed on what may be dragged: past a few pixels it drags what `payload` gives, none for nothing. */
  press(event: ReactPointerEvent, payload: () => DragPayload | null): void;
}

const DragContext = createContext<Drag | null>(null);
const NO_STORE = new DragStore();

/** Dragging on this page: null elsewhere. */
export function useDrag(): Drag | null {
  return useContext(DragContext);
}

/** The folder under the pointer while something is dragged, where it is, and whether a drop there does anything. */
export function useDropTarget(): { id: number; place: DropPlace; ok: boolean } | null {
  const store = useContext(DragContext)?.store ?? NO_STORE;
  const key = useSyncExternalStore(store.subscribe, () => {
    const { target } = store.state;
    const ok = target?.verdict === "move" || target?.verdict === "copy" || target?.verdict === "ask";
    return target ? `${target.folder.id}:${target.place}:${ok ? 1 : 0}` : "";
  });
  return useMemo(() => {
    if (key === "") {
      return null;
    }
    const [id, place, ok] = key.split(":");
    return { id: Number(id), place: place as DropPlace, ok: ok === "1" };
  }, [key]);
}

/** The folder a drop element names (`data-drop-folder`) under a point, and where that element is. */
function folderAt(x: number, y: number, tree: FolderTree): { folder: FolderNode; place: DropPlace } | null {
  // A page without layout (a test's) finds nothing.
  const element = typeof document.elementFromPoint === "function" ? document.elementFromPoint(x, y) : null;
  const holder = element?.closest<HTMLElement>("[data-drop-folder]");
  const folder = holder ? tree.byId.get(Number(holder.dataset.dropFolder)) : undefined;
  if (!holder || !folder) {
    return null;
  }
  const place = holder.dataset.dropPlace;
  return { folder, place: place === "tree" || place === "tile" ? place : "shown" };
}

/** The element that scrolls at a point: the tree's rows or the grid. */
function scrollerAt(x: number, y: number): HTMLElement | null {
  if (typeof document.elementFromPoint !== "function") {
    return null;
  }
  return document.elementFromPoint(x, y)?.closest<HTMLElement>(".folder-tree-rows, .timeline-scroll") ?? null;
}

/** What the page gives the drag: its folders, and what a drop does. */
interface Page {
  tree: FolderTree;
  /** Dropped onto a folder: copied there, or moved. */
  onDrop(payload: DragPayload, target: FolderNode, copy: boolean): void;
  /** Dropped from Explorer onto a folder, `count` of them: copied in, or moved. */
  onDropFromExplorer(target: FolderNode, count: number, move: boolean): void;
  /** The pointer has rested on a closed folder of the tree: it opens, to go further down. */
  onRest(folder: FolderNode): void;
}

/** What the drag reads of the page as the pointer moves: its page, the settings, and where a drop that asks goes. */
interface Aim {
  page: Page;
  clicks: ClickSettings;
  drop(payload: DragPayload, target: FolderNode, act: "move" | "copy" | "ask", at: MenuPoint): void;
  dropFromExplorer(target: FolderNode, count: number, act: DropMode, at: MenuPoint): void;
}

interface Controller extends Drag {
  /** Files and folders from Explorer over the window, as the backend tells. */
  explorerDrag(drag: ExplorerDrag): void;
  /** The page as it is now, which a drag reads as the pointer moves. */
  setAim(aim: Aim): void;
}

function createController(): Controller {
  const store = new DragStore();
  const current: { current: Aim } = {
    current: {
      page: { tree: EMPTY_TREE, onDrop: () => undefined, onDropFromExplorer: () => undefined, onRest: () => undefined },
      clicks: EXPLORER_CLICKS,
      drop: () => undefined,
      dropFromExplorer: () => undefined,
    },
  };
  let dwellTimer: ReturnType<typeof setTimeout> | undefined;
  let scrollFrame = 0;
  let pointer = { x: 0, y: 0 };

  const aim = (x: number, y: number) => {
    pointer = { x, y };
    const { inApp } = store.state;
    const { page, clicks } = current.current;
    const at = folderAt(x, y, page.tree);
    const folder = at?.folder ?? null;
    const verdict: Verdict | null = folder
      ? inApp
        ? verdictOf(inApp.payload, folder, page.tree, dragAct(clicks, inApp.keys))
        : clicks.fromExplorer
      : null;
    const before = store.state.target;
    if (before?.folder.id !== folder?.id || before?.place !== at?.place || before?.verdict !== verdict) {
      store.set({ target: at && verdict ? { folder: at.folder, place: at.place, verdict } : null });
      clearTimeout(dwellTimer);
      // A closed folder of the tree with folders in it opens once the pointer rests on it.
      const row = at && document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-drop-closed]");
      if (folder && row) {
        dwellTimer = setTimeout(() => current.current.page.onRest(folder), OPEN_AFTER_MS);
      }
    }
    const verdictNow = store.state.target?.verdict;
    document.body.dataset.dragging = !verdictNow
      ? "none"
      : verdictNow === "itself" || verdictNow === "here"
        ? "no"
        : verdictNow;
  };

  const scroll = () => {
    const scroller = scrollerAt(pointer.x, pointer.y);
    if (scroller) {
      const box = scroller.getBoundingClientRect();
      const above = pointer.y - box.top;
      const below = box.bottom - pointer.y;
      if (above < SCROLL_EDGE_PX) {
        scroller.scrollTop -= Math.ceil(SCROLL_SPEED_PX * (1 - above / SCROLL_EDGE_PX));
      } else if (below < SCROLL_EDGE_PX) {
        scroller.scrollTop += Math.ceil(SCROLL_SPEED_PX * (1 - below / SCROLL_EDGE_PX));
      }
    }
    scrollFrame = requestAnimationFrame(scroll);
  };

  const end = () => {
    clearTimeout(dwellTimer);
    cancelAnimationFrame(scrollFrame);
    document.body.removeAttribute("data-dragging");
    store.set(IDLE);
  };

  const press: Drag["press"] = (event, payload) => {
    if (event.button !== 0 || event.pointerType === "touch") {
      return;
    }
    const start = { x: event.clientX, y: event.clientY };
    let started = false;
    const listen = (on: boolean) => {
      const change = on ? window.addEventListener : window.removeEventListener;
      change("pointermove", move);
      change("pointerup", up);
      change("pointercancel", cancel);
      change("blur", cancel);
      change("keydown", key);
      change("keyup", key);
    };
    function move(moved: PointerEvent) {
      const keys = { ctrl: moved.ctrlKey || moved.metaKey, shift: moved.shiftKey };
      if (!started) {
        if (Math.hypot(moved.clientX - start.x, moved.clientY - start.y) < DRAG_AFTER_PX) {
          return;
        }
        const dragged = payload();
        if (!dragged) {
          listen(false);
          return;
        }
        started = true;
        store.set({ inApp: { payload: dragged, x: moved.clientX, y: moved.clientY, keys } });
        scrollFrame = requestAnimationFrame(scroll);
      }
      const { inApp } = store.state;
      if (inApp) {
        store.set({ inApp: { ...inApp, x: moved.clientX, y: moved.clientY, keys } });
        aim(moved.clientX, moved.clientY);
      }
    }
    function key(pressed: KeyboardEvent) {
      const { inApp } = store.state;
      if (!started || !inApp) {
        return;
      }
      if (pressed.key === "Escape") {
        pressed.preventDefault();
        listen(false);
        end();
        return;
      }
      const keys = { ctrl: pressed.ctrlKey || pressed.metaKey, shift: pressed.shiftKey };
      if (keys.ctrl !== inApp.keys.ctrl || keys.shift !== inApp.keys.shift) {
        store.set({ inApp: { ...inApp, keys } });
        aim(inApp.x, inApp.y);
      }
    }
    function up() {
      listen(false);
      if (!started) {
        return;
      }
      swallowClick();
      const { inApp, target } = store.state;
      end();
      if (inApp && target && (target.verdict === "move" || target.verdict === "copy" || target.verdict === "ask")) {
        current.current.drop(inApp.payload, target.folder, target.verdict, { x: inApp.x, y: inApp.y });
      }
    }
    function cancel() {
      listen(false);
      if (started) {
        end();
      }
    }
    listen(true);
  };

  const explorerDrag = ({ kind, x, y, count }: ExplorerDrag) => {
    if (store.state.inApp) {
      return;
    }
    if (kind === "leave") {
      end();
      return;
    }
    const total = count || store.state.explorer?.count || 0;
    if (kind === "drop") {
      const { page, clicks } = current.current;
      const folder = folderAt(x, y, page.tree)?.folder ?? store.state.target?.folder ?? null;
      end();
      if (folder) {
        current.current.dropFromExplorer(folder, total, clicks.fromExplorer, { x, y });
      }
      return;
    }
    if (!store.state.explorer) {
      scrollFrame = requestAnimationFrame(scroll);
    }
    store.set({ explorer: { x, y, count: total } });
    aim(x, y);
  };

  return {
    store,
    press,
    explorerDrag,
    setAim: (next) => {
      current.current = next;
    },
  };
}

/** A drop that asks: what goes where, and what each choice does. */
interface Asking {
  at: MenuPoint;
  title: string;
  run(copy: boolean): void;
}

export function DragProvider({ children, ...page }: Page & { children: ReactNode }) {
  const backend = useBackend();
  const { t } = useI18n();
  const { settings } = useSettings();
  const [controller] = useState(createController);
  const [asking, setAsking] = useState<Asking | null>(null);
  useLayoutEffect(() => {
    controller.setAim({
      page,
      clicks: settings.clicks,
      drop: (payload, target, act, at) => {
        if (act === "ask") {
          const what =
            payload.name ??
            t.transferWhat(
              payload.selection.items?.length ?? 0,
              payload.selection.files?.length ?? 0,
              payload.selection.folders?.length ?? 0,
            );
          setAsking({ at, title: t.dragAskTitle(what, target.name), run: (copy) => page.onDrop(payload, target, copy) });
        } else {
          page.onDrop(payload, target, act === "copy");
        }
      },
      dropFromExplorer: (target, count, act, at) => {
        if (act === "ask") {
          setAsking({ at, title: t.dropAskTitle(target.name), run: (copy) => page.onDropFromExplorer(target, count, !copy) });
        } else {
          page.onDropFromExplorer(target, count, act === "move");
        }
      },
    });
  });
  useEffect(() => backend.onExplorerDrag(controller.explorerDrag), [backend, controller]);
  return (
    <DragContext.Provider value={controller}>
      {children}
      <DragGhost store={controller.store} clicks={settings.clicks} />
      {asking && (
        <ContextMenu
          at={asking.at}
          label={asking.title}
          title={asking.title}
          entries={[
            {
              label: t.moveHere,
              icon: <FolderInput size={16} strokeWidth={2} />,
              strong: true,
              run: () => asking.run(false),
            },
            { label: t.copyHere, icon: <Copy size={16} strokeWidth={2} />, run: () => asking.run(true) },
            "divider",
            { label: t.cancel, icon: null },
          ]}
          onClose={() => setAsking(null)}
        />
      )}
    </DragContext.Provider>
  );
}

/** Beside the pointer: what goes, how many, and what a drop does there. */
function DragGhost({ store, clicks }: { store: DragStore; clicks: ClickSettings }) {
  const { t, f } = useI18n();
  const state = useSyncExternalStore(store.subscribe, () => store.state);
  const { inApp, explorer, target } = state;
  if (!inApp && !explorer) {
    return null;
  }
  const at = inApp ?? explorer!;
  const name = target?.folder.name ?? "";
  let label: string;
  let hint: string | null = null;
  let mark: "copy" | "no" | null = null;
  if (!target) {
    label = inApp ? t.dragOntoFolder : t.dropOntoFolder(clicks.fromExplorer);
  } else if (target.verdict === "itself") {
    label = t.dragIntoItself;
    mark = "no";
  } else if (target.verdict === "here") {
    label = t.dragAlreadyHere;
    mark = "no";
  } else {
    label =
      target.verdict === "copy" ? t.dragCopyTo(name) : target.verdict === "ask" ? t.dragAskTo(name) : t.dragMoveTo(name);
    mark = target.verdict === "copy" ? "copy" : null;
    // What a key held does, or what letting go of it does; Explorer does not tell the keys.
    hint = inApp ? t.dragHint(clicks.drag, keyHeld(clicks.drag, inApp.keys)) : null;
  }
  const previews = inApp?.payload.previews ?? [];
  const count = inApp?.payload.count ?? explorer?.count ?? 0;
  return createPortal(
    <div className="drag-ghost" style={{ left: at.x + 14, top: at.y + 16 }} aria-hidden>
      {previews.length > 0 && (
        <div className="drag-ghost-cards">
          {previews.map((preview, index) => (
            <span key={index} className="drag-ghost-card" data-index={index}>
              {preview.kind === "image" ? (
                <img src={preview.url} alt="" draggable={false} />
              ) : preview.kind === "file" ? (
                <FileKindIcon name={preview.name} kind={preview.fileKind} size={22} />
              ) : (
                <Folder size={24} strokeWidth={1.5} />
              )}
            </span>
          ))}
          {count > 1 && <span className="drag-ghost-count">{f.number(count)}</span>}
        </div>
      )}
      <div className="drag-ghost-label" data-mark={mark ?? undefined}>
        {mark === "copy" && <Plus size={13} strokeWidth={3} />}
        {mark === "no" && <Ban size={13} strokeWidth={2.5} />}
        <span>
          <span className="drag-ghost-what">{label}</span>
          {hint && <span className="drag-ghost-hint">{hint}</span>}
        </span>
      </div>
    </div>,
    document.body,
  );
}
