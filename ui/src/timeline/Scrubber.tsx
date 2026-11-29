// The year scrubber down the timeline's right edge: the years at their place, a marker where the view is, and a drag
// that goes anywhere at once, showing the month it is at.

import { useLayoutEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import { useI18n } from "../i18n/i18n";
import { firstBlockBelow, type TimelineLayout } from "../layout/justified";

const MIN_LABEL_GAP = 18;

export function Scrubber({
  layout,
  scrollTop,
  viewportHeight,
  onScrollTo,
}: {
  layout: TimelineLayout;
  scrollTop: number;
  viewportHeight: number;
  onScrollTo(y: number): void;
}) {
  const { t, f } = useI18n();
  const element = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState(0);
  const [hover, setHover] = useState<{ y: number; month: string } | null>(null);
  const dragging = useRef(false);
  const maxScroll = Math.max(1, layout.height - viewportHeight);

  useLayoutEffect(() => {
    const area = element.current;
    if (!area) {
      return undefined;
    }
    const measure = () => setHeight(area.clientHeight);
    measure();
    if (typeof ResizeObserver === "undefined") {
      return undefined;
    }
    const observer = new ResizeObserver(measure);
    observer.observe(area);
    return () => observer.disconnect();
  }, []);

  const years = useMemo(() => {
    const starts: { year: number; top: number }[] = [];
    for (const block of layout.blocks) {
      if (block.kind === "month" && starts[starts.length - 1]?.year !== block.year) {
        starts.push({ year: block.year, top: block.top });
      }
    }
    return starts;
  }, [layout]);

  const labels = useMemo(() => {
    const shown: { year: number; y: number }[] = [];
    let last = -Infinity;
    for (const start of years) {
      const y = Math.min(1, start.top / maxScroll) * height;
      if (y - last >= MIN_LABEL_GAP && y <= height - 8) {
        shown.push({ year: start.year, y });
        last = y;
      }
    }
    return shown;
  }, [years, maxScroll, height]);

  const markerY = Math.min(1, Math.max(0, scrollTop / maxScroll)) * height;
  let currentYear = years[0]?.year;
  for (const start of years) {
    if (start.top <= scrollTop + 1) {
      currentYear = start.year;
    }
  }

  const monthAt = (contentY: number): string => {
    const index = Math.min(layout.blocks.length - 1, firstBlockBelow(layout.blocks, contentY));
    for (let at = index; at >= 0; at -= 1) {
      const block = layout.blocks[at]!;
      if (block.kind === "month") {
        return block.month;
      }
    }
    return "";
  };

  const place = (event: PointerEvent<HTMLDivElement>) => {
    const area = element.current;
    if (!area || height <= 0) {
      return;
    }
    const rect = area.getBoundingClientRect();
    const y = Math.min(height, Math.max(0, event.clientY - rect.top));
    const contentY = (y / height) * maxScroll;
    setHover({ y, month: monthAt(contentY + 1) });
    return contentY;
  };

  return (
    <div
      className="scrubber"
      ref={element}
      role="scrollbar"
      aria-label={t.years}
      aria-orientation="vertical"
      aria-controls="timeline"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round((scrollTop / maxScroll) * 100)}
      tabIndex={-1}
      onPointerDown={(event) => {
        dragging.current = true;
        event.currentTarget.setPointerCapture(event.pointerId);
        const y = place(event);
        if (y !== undefined) {
          onScrollTo(y);
        }
      }}
      onPointerMove={(event) => {
        const y = place(event);
        if (dragging.current && y !== undefined) {
          onScrollTo(y);
        }
      }}
      onPointerUp={(event) => {
        dragging.current = false;
        event.currentTarget.releasePointerCapture(event.pointerId);
      }}
      onPointerLeave={() => {
        if (!dragging.current) {
          setHover(null);
        }
      }}
    >
      <div className="scrubber-track" />
      {labels.map((label) => (
        <span
          key={label.year}
          className="scrubber-year"
          data-current={label.year === currentYear || undefined}
          style={{ top: label.y }}
        >
          {f.year(label.year)}
        </span>
      ))}
      <span className="scrubber-marker" style={{ top: markerY }} />
      {hover && hover.month && (
        <span className="scrubber-hover" style={{ top: hover.y }}>
          {f.monthHeading(hover.month)}
        </span>
      )}
    </div>
  );
}
