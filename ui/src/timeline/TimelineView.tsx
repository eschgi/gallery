// A timeline with its top bar, its selection, its viewer and its slideshow: the home page, and an album's page with the
// album's items.

import { BookMinus, ChevronDown, Copy, FolderInput, FolderOpen, MonitorPlay, Trash, X } from "lucide-react";
import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { AlbumRef, AlbumSummary, SearchFilter, ShowFilter, TimelineEntry } from "../api/types";
import { ConfirmDialog } from "../components/Dialog";
import { useI18n } from "../i18n/i18n";
import { rowHeightFor } from "../layout/justified";
import { Slideshow } from "../slideshow/Slideshow";
import { errorText, useBackend, useLibrary, useSettings, useToast } from "../state/app";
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
import { daysOf, entryOf, inOrder, useTimelineModel, wholeMonthOf, type TimelineModel } from "./model";
import { moveMessage } from "./moveMessage";
import { TimelineGrid, type GridHandlers } from "./TimelineGrid";
import "./timeline.css";

/**
 * Lets the header's actions name themselves while they fit beside its title, and stand as icons named in their
 * tooltips when they do not: in a narrow window, in a long language, with one more action on an album's page. It marks
 * the header `data-compact`, measured with the names shown: again whenever what it says changes, and once it is as
 * wide as the names needed.
 */
export function useCompactActions(header: HTMLElement | null) {
  useLayoutEffect(() => {
    if (!header) {
      return undefined;
    }
    let needed = 0;
    const fit = () => {
      if (header.hasAttribute("data-compact")) {
        if (header.clientWidth < needed) {
          return;
        }
        header.removeAttribute("data-compact");
      }
      // The actions never shrink: what does not fit either spills out of the header or squeezes its title.
      const title = header.querySelector<HTMLElement>(".selection-title, .page-title");
      const short = Math.max(header.scrollWidth - header.clientWidth, title ? title.scrollWidth - title.clientWidth : 0);
      if (short > 1) {
        needed = header.clientWidth + short;
        header.setAttribute("data-compact", "");
      }
    };
    const measureAgain = () => {
      header.removeAttribute("data-compact");
      fit();
    };
    measureAgain();
    // Its words and actions (the count, the day, the language, an album's own action), not the mark it is given.
    const changes = new MutationObserver(measureAgain);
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
}: {
  album: AlbumRef | null;
  viewKey: string;
  /** The top bar's left side while nothing is selected. */
  title(total: number | null): ReactNode;
  /** The viewer's way back. */
  backLabel: string;
  /** On an album of one's own: Remove from album. */
  ownAlbum?: AlbumSummary | null;
  /** What shows when there is nothing at all. */
  empty: ReactNode;
  /** Only the items a search found (the page of a search's results). */
  search?: SearchFilter | null;
  /** Photos or videos alone, whatever the settings say; the header then offers no choice of its own. */
  show?: ShowFilter;
  /** What shows between the header and the items. */
  above?: ReactNode;
  /** The item the viewer opens on, once the timeline has it. */
  openItem?: number | null;
}) {
  const backend = useBackend();
  const { t, f } = useI18n();
  const { settings, update } = useSettings();
  const library = useLibrary();
  const toast = useToast();
  const showing = fixedShow ?? settings.show;
  const query = useMemo(
    () => ({ sort: settings.sort, order: settings.order, show: showing, album, search }),
    [settings.sort, settings.order, showing, album, search],
  );
  const { model, failed } = useTimelineModel(backend, query, library.itemsVersion);
  const [selection, setSelection] = useState<Selection>(NOTHING_SELECTED);
  const lastClicked = useRef<number | null>(null);
  const [viewerId, setViewerId] = useState<number | null>(null);
  const [recycleIds, setRecycleIds] = useState<number[] | null>(null);
  const [viewerIndex, setViewerIndex] = useState(0);
  const [slideshow, setSlideshow] = useState<Playing | null>(null);
  const modelRef = useRef(model);
  useLayoutEffect(() => {
    modelRef.current = model;
  });

  // A new timeline drops from the selection what it no longer shows; when the item in the viewer is gone, the next
  // one takes its place.
  const [shownModel, setShownModel] = useState(model);
  const [opened, setOpened] = useState<number | null>(null);
  if (model && openItem !== null && opened !== openItem && model.position.has(openItem)) {
    setOpened(openItem);
    setViewerIndex(model.position.get(openItem) ?? 0);
    setViewerId(openItem);
  }
  if (model !== shownModel) {
    setShownModel(model);
    if (model) {
      setSelection((current) => keepShown(current, model.position));
      if (viewerId !== null && !model.position.has(viewerId)) {
        setViewerId(model.order[Math.min(viewerIndex, model.order.length - 1)] ?? null);
      }
    }
  }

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
      onSelect: (id, mode) => {
        const current = modelRef.current;
        if (!current) {
          return;
        }
        const from = lastClicked.current;
        setSelection((selected) =>
          mode === "range" && from !== null
            ? selectRange(selected, current.order, current.position, from, id)
            : toggleItem(selected, id),
        );
        lastClicked.current = id;
      },
    }),
    [],
  );

  const clear = useCallback(() => {
    setSelection(NOTHING_SELECTED);
    lastClicked.current = null;
  }, []);

  const selectedIds = useMemo(() => (model ? inOrder(model, selection) : []), [model, selection]);
  const days = useMemo(() => (model ? daysOf(model, selection) : []), [model, selection]);
  const month = useMemo(
    () => (model ? wholeMonthOf(model, days, selectedIds.length) : null),
    [model, days, selectedIds.length],
  );

  const fail = useCallback(
    (error: unknown) => toast.show({ message: errorText(t, error), tone: "error" }),
    [toast, t],
  );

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

  const move = (ids: number[]) => {
    backend.moveTo(ids).then((report) => {
      if (!report) {
        return;
      }
      toast.show({ message: moveMessage(t, report), tone: report.failed > 0 ? "error" : "info" });
      if (report.moved > 0) {
        clear();
        library.itemsChanged();
        library.reloadAlbums();
      }
    }, fail);
  };

  const recycle = (ids: number[]) => {
    setRecycleIds(null);
    backend.moveToRecycleBin(ids).then((moved) => {
      toast.show({ message: t.recycled(moved) });
      setSelection((current) => {
        const next = new Set(current);
        for (const id of ids) {
          next.delete(id);
        }
        return next;
      });
      library.itemsChanged();
      library.reloadAlbums();
      library.reloadFolders();
    }, fail);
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
        setSelection(selectAll(model.order));
      }
    } else if (event.key === "Escape" && selection.size > 0) {
      clear();
    } else if (event.key === "Delete" && selection.size > 0 && model) {
      setRecycleIds(inOrder(model, selection));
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

  const header =
    selection.size > 0 ? (
      <header ref={setHeaderBar} className="page-header page-header-selecting">
        <button type="button" className="icon-btn" aria-label={t.clearSelection} title={t.clearSelection} onClick={clear}>
          <X size={20} strokeWidth={2} aria-hidden />
        </button>
        <div className="selection-title">
          <span className="selection-count">{t.selected(selection.size)}</span>
          {selectionFrom && <span className="selection-from">{selectionFrom}</span>}
        </div>
        <div className="page-controls">
          <AlbumPicker
            itemIds={selectedIds}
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
            className="btn btn-ghost btn-collapsible"
            title={t.slideshow}
            onClick={() => startSlideshow(selectedIds, null, false)}
          >
            <MonitorPlay size={18} strokeWidth={2} aria-hidden />
            <span className="btn-label">{t.slideshow}</span>
          </button>
          {ownAlbum && (
            <button
              type="button"
              className="btn btn-ghost btn-collapsible"
              title={t.removeFromAlbum}
              onClick={() => {
                const ids = selectedIds;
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
          <button
            type="button"
            className="btn btn-ghost btn-collapsible"
            title={t.copyTo}
            onClick={() => {
              backend.copyTo(selectedIds).then((report) => {
                if (report) {
                  const copied = t.copied(report.copied, report.destination);
                  toast.show({
                    message: report.failed > 0 ? `${copied} · ${t.copyFailed(report.failed)}` : copied,
                    tone: report.failed > 0 ? "error" : "info",
                  });
                }
              }, fail);
            }}
          >
            <Copy size={18} strokeWidth={2} aria-hidden />
            <span className="btn-label">{t.copyTo}</span>
          </button>
          <button type="button" className="btn btn-ghost btn-collapsible" title={t.moveTo} onClick={() => move(selectedIds)}>
            <FolderInput size={18} strokeWidth={2} aria-hidden />
            <span className="btn-label">{t.moveTo}</span>
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-collapsible"
            title={t.showInExplorer}
            onClick={() => {
              const first = selectedIds[0];
              if (first !== undefined) {
                backend.revealInExplorer(first).catch(fail);
              }
            }}
          >
            <FolderOpen size={18} strokeWidth={2} aria-hidden />
            <span className="btn-label">{t.showInExplorer}</span>
          </button>
          <button
            type="button"
            className="icon-btn"
            aria-label={t.moveToRecycleBin}
            title={t.moveToRecycleBin}
            onClick={() => setRecycleIds(selectedIds)}
          >
            <Trash size={19} strokeWidth={2} aria-hidden />
          </button>
        </div>
      </header>
    ) : (
      <header ref={setHeaderBar} className="page-header">
        <div className="page-title">{title(model ? model.timeline.total : null)}</div>
        <div className="page-controls">
          {model && model.order.length > 0 && (
            <button
              type="button"
              className="btn btn-ghost btn-collapsible"
              title={t.slideshow}
              onClick={() => startSlideshow(model.order, null, false)}
            >
              <MonitorPlay size={18} strokeWidth={2} aria-hidden />
              <span className="btn-label">{t.slideshow}</span>
            </button>
          )}
          {fixedShow === undefined && <ShowControl />}
          <SortControl />
          <SizeControl />
        </div>
      </header>
    );

  const memoryKey = `${viewKey}|${settings.sort}|${settings.order}|${showing}`;
  let body: ReactNode = null;
  if (model && model.order.length > 0) {
    body = (
      <TimelineGrid
        key={memoryKey}
        model={model}
        rowHeight={rowHeightFor(settings.thumbnailSize)}
        groupBy={settings.groupBy}
        selection={selection}
        memoryKey={memoryKey}
        handlers={handlers}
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
          onRecycle={(ids) => setRecycleIds(ids)}
          onAdded={() => undefined}
          onSlideshow={(id) => startSlideshow(model.order, id, true)}
        />
      )}
      {slideshow && <Slideshow entries={slideshow.entries} start={slideshow.start} onClose={endSlideshow} />}
      {recycleIds && recycleIds.length > 0 && (
        <ConfirmDialog
          title={t.recycleQuestion(recycleIds.length)}
          detail={t.recycleDetail(recycleIds.length)}
          confirmLabel={t.moveToRecycleBin}
          danger
          onConfirm={() => recycle(recycleIds)}
          onCancel={() => setRecycleIds(null)}
        />
      )}
    </section>
  );
}
