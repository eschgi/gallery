// The timeline's grid: months, days and their justified rows, of which only those near the viewport are in the page.
// The view keeps its place when items arrive, the window is resized or the thumbnails change size: the item at the top
// stays at the top.

import { Check, Minus, Play } from "lucide-react";
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import type { TimelineEntry } from "../api/types";
import { useI18n } from "../i18n/i18n";
import { firstBlockBelow, layoutTimeline, TIMELINE_METRICS, visibleBlocks, type TimelineLayout } from "../layout/justified";
import { useBackend, useNavigation } from "../state/app";
import { dayState, selectedCount, type Selection } from "../state/selection";
import { kindOf, type TimelineModel } from "./model";
import { Scrubber } from "./Scrubber";

const OVERSCAN = 800;
/** Where jsdom (and a window not drawn yet) measures nothing. */
const FALLBACK_WIDTH = 1100;
const FALLBACK_HEIGHT = 840;

export interface GridHandlers {
  onToggleDay(group: number): void;
  onOpen(id: number): void;
  onSelect(id: number, mode: "toggle" | "range"): void;
}

interface TileProps {
  entry: TimelineEntry;
  day: string | null;
  top: number;
  left: number;
  width: number;
  height: number;
  selected: boolean;
  selecting: boolean;
  handlers: GridHandlers;
}

const Tile = memo(function Tile({ entry, day, top, left, width, height, selected, selecting, handlers }: TileProps) {
  const backend = useBackend();
  const { t, f } = useI18n();
  const [failed, setFailed] = useState(false);
  const [id, , kindCode, durationMs, minuteOfDay, stamp] = entry;
  const kind = kindOf(entry);
  const time = f.minuteOfDay(minuteOfDay);
  const open = (event: MouseEvent) => {
    if (event.shiftKey) {
      handlers.onSelect(id, "range");
    } else if (selecting || event.ctrlKey || event.metaKey) {
      handlers.onSelect(id, "toggle");
    } else {
      handlers.onOpen(id);
    }
  };
  const check = (event: MouseEvent) => {
    handlers.onSelect(id, event.shiftKey ? "range" : "toggle");
  };
  return (
    <div
      className="tile"
      data-selected={selected || undefined}
      data-failed={failed || undefined}
      style={{ top, left, width, height }}
    >
      <button
        type="button"
        className="tile-open"
        aria-label={t.itemLabel(kind, day ? f.day(day) : null, time)}
        onClick={open}
        onMouseDown={(event) => {
          if (event.shiftKey) {
            event.preventDefault();
          }
        }}
      >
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
      </button>
      <button
        type="button"
        className="tile-check"
        aria-pressed={selected}
        aria-label={selected ? t.deselectItem(kind, time) : t.selectItem(kind, time)}
        onClick={check}
        onMouseDown={(event) => {
          if (event.shiftKey) {
            event.preventDefault();
          }
        }}
      >
        <Check size={14} strokeWidth={3} aria-hidden />
      </button>
    </div>
  );
});

function DayHeader({
  day,
  ids,
  group,
  top,
  height,
  selection,
  onToggle,
}: {
  day: string;
  ids: readonly number[];
  group: number;
  top: number;
  height: number;
  selection: Selection;
  onToggle(group: number): void;
}) {
  const { t, f } = useI18n();
  const state = dayState(selection, ids);
  const count = selectedCount(selection, ids);
  const daySentence = f.day(day);
  return (
    <div className="day" style={{ top, height }}>
      <button
        type="button"
        className="daycheck"
        data-state={state}
        aria-pressed={state === "all" ? true : state === "some" ? "mixed" : false}
        aria-label={state === "all" ? t.deselectDay(ids.length, daySentence) : t.selectDay(ids.length, daySentence)}
        onClick={() => onToggle(group)}
      >
        <span className="daycheck-ring">
          {state === "all" && <Check size={14} strokeWidth={3} aria-hidden />}
          {state === "some" && <Minus size={14} strokeWidth={3} aria-hidden />}
        </span>
      </button>
      <h3>{f.dayHeading(day)}</h3>
      <span className="day-count">{t.dayCount(ids.length, count)}</span>
    </div>
  );
}

function rowBlockOf(layout: TimelineLayout, model: TimelineModel, itemId: number) {
  const index = model.position.get(itemId);
  if (index === undefined) {
    return null;
  }
  const group = model.groupOf[index]!;
  const inGroup = index - model.groupStart[group]!;
  for (const block of layout.blocks) {
    if (block.kind === "row" && block.group === group) {
      const last = block.tiles[block.tiles.length - 1]!;
      if (inGroup >= block.tiles[0]!.index && inGroup <= last.index) {
        return block;
      }
    }
  }
  return null;
}

export function TimelineGrid({
  model,
  rowHeight,
  selection,
  memoryKey,
  handlers,
}: {
  model: TimelineModel;
  rowHeight: number;
  selection: Selection;
  /** Where the view's place is kept while the user is elsewhere. */
  memoryKey: string;
  handlers: GridHandlers;
}) {
  const { scrollMemory } = useNavigation();
  const scroller = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLDivElement>(null);
  const [viewport, setViewport] = useState({ width: 0, height: 0 });
  const [scrollTop, setScrollTop] = useState(0);
  const anchor = useRef<{ itemId: number; offset: number } | null>(scrollMemory.get(memoryKey) ?? null);
  const frame = useRef(0);
  const grouped = model.timeline.grouped;

  useLayoutEffect(() => {
    const element = scroller.current;
    const area = canvas.current;
    if (!element || !area) {
      return undefined;
    }
    const measure = () =>
      setViewport({ width: area.clientWidth || FALLBACK_WIDTH, height: element.clientHeight || FALLBACK_HEIGHT });
    measure();
    if (typeof ResizeObserver === "undefined") {
      return undefined;
    }
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    observer.observe(area);
    return () => observer.disconnect();
  }, []);

  const layout = useMemo(
    () =>
      layoutTimeline(model.timeline.groups, {
        width: viewport.width,
        rowHeight,
        gap: TIMELINE_METRICS.gap,
        grouped,
        monthHeight: TIMELINE_METRICS.monthHeight,
        dayHeight: TIMELINE_METRICS.dayHeight,
        dayGap: TIMELINE_METRICS.dayGap,
      }),
    [model, viewport.width, rowHeight, grouped],
  );

  const layoutRef = useRef(layout);
  const modelRef = useRef(model);
  useLayoutEffect(() => {
    layoutRef.current = layout;
    modelRef.current = model;
  });

  const recordAnchor = useCallback((top: number) => {
    const current = layoutRef.current;
    if (top <= 0) {
      anchor.current = null;
      return;
    }
    for (let index = firstBlockBelow(current.blocks, top); index < current.blocks.length; index += 1) {
      const block = current.blocks[index]!;
      if (block.kind === "row") {
        const itemId = modelRef.current.groupIds[block.group]?.[block.tiles[0]!.index];
        if (itemId !== undefined) {
          anchor.current = { itemId, offset: block.top - top };
        }
        return;
      }
    }
  }, []);

  // A new layout keeps the item at the top where it was.
  useLayoutEffect(() => {
    const element = scroller.current;
    if (!element || layout.width <= 0) {
      return;
    }
    const kept = anchor.current;
    if (kept) {
      const block = rowBlockOf(layout, model, kept.itemId);
      if (block) {
        element.scrollTop = Math.max(0, block.top - kept.offset);
      }
    }
    setScrollTop(element.scrollTop);
  }, [layout, model]);

  useEffect(
    () => () => {
      cancelAnimationFrame(frame.current);
      if (anchor.current) {
        scrollMemory.set(memoryKey, anchor.current);
      } else {
        scrollMemory.delete(memoryKey);
      }
    },
    [memoryKey, scrollMemory],
  );

  const onScroll = () => {
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => {
      const element = scroller.current;
      if (element) {
        setScrollTop(element.scrollTop);
        recordAnchor(element.scrollTop);
      }
    });
  };

  const scrollTo = useCallback((y: number) => {
    const element = scroller.current;
    if (element) {
      element.scrollTop = y;
      setScrollTop(element.scrollTop);
      recordAnchor(element.scrollTop);
    }
  }, [recordAnchor]);

  const blocks = visibleBlocks(layout, scrollTop - OVERSCAN, scrollTop + (viewport.height || FALLBACK_HEIGHT) + OVERSCAN);
  const selecting = selection.size > 0;

  return (
    <div className="timeline-body" data-grouped={grouped || undefined} data-selecting={selecting || undefined}>
      <div className="timeline-scroll" id="timeline" ref={scroller} onScroll={onScroll}>
        <div className="timeline-canvas" ref={canvas} style={{ height: layout.height }}>
          {blocks.map((block) => {
            if (block.kind === "month") {
              return (
                <MonthHeading key={`m${block.month}`} month={block.month} top={block.top} height={block.height} />
              );
            }
            const group = model.timeline.groups[block.group]!;
            if (block.kind === "day") {
              return (
                <DayHeader
                  key={`d${group.day}`}
                  day={group.day!}
                  ids={model.groupIds[block.group]!}
                  group={block.group}
                  top={block.top}
                  height={block.height}
                  selection={selection}
                  onToggle={handlers.onToggleDay}
                />
              );
            }
            return block.tiles.map((tile) => {
              const entry = group.items[tile.index]!;
              return (
                <Tile
                  key={entry[0]}
                  entry={entry}
                  day={group.day}
                  top={block.top}
                  left={tile.left}
                  width={tile.width}
                  height={block.height}
                  selected={selection.has(entry[0])}
                  selecting={selecting}
                  handlers={handlers}
                />
              );
            });
          })}
        </div>
      </div>
      {grouped && layout.height > 0 && (
        <Scrubber
          layout={layout}
          scrollTop={scrollTop}
          viewportHeight={viewport.height || FALLBACK_HEIGHT}
          onScrollTo={scrollTo}
        />
      )}
    </div>
  );
}

function MonthHeading({ month, top, height }: { month: string; top: number; height: number }) {
  const { f } = useI18n();
  return (
    <h2 className="month" style={{ top, height }}>
      {f.monthHeading(month)}
    </h2>
  );
}
