// The timeline's controls in its top bar: Show with how many of each kind there are, the sort with its grouping, and
// the thumbnail size.

import { ArrowDownWideNarrow, Check, ChevronDown, Grid2x2, Grid3x3, ListFilter } from "lucide-react";
import { Fragment, useState } from "react";
import type { GroupBy, KindCounts, ShowFilter, SortField, SortOrder } from "../api/types";
import { Popover } from "../components/Popover";
import { useI18n } from "../i18n/i18n";
import { useSettings } from "../state/app";

/** The menu Show's choices, in its order: a divider above the files' kinds and above Everything. */
const SHOWS: readonly { value: ShowFilter; divider: boolean }[] = [
  { value: "all", divider: false },
  { value: "photos", divider: false },
  { value: "videos", divider: false },
  { value: "documents", divider: true },
  { value: "audio", divider: false },
  { value: "archives", divider: false },
  { value: "other", divider: false },
  { value: "everything", divider: true },
];

/** How many a choice of Show shows, of the counts the timeline gives. */
export function countFor(counts: KindCounts, show: ShowFilter): number {
  switch (show) {
    case "all":
      return counts.photos + counts.videos;
    case "photos":
      return counts.photos;
    case "videos":
      return counts.videos;
    case "documents":
      return counts.documents;
    case "audio":
      return counts.audio;
    case "archives":
      return counts.archives;
    case "other":
      return counts.other;
    case "everything":
      return counts.photos + counts.videos + counts.documents + counts.audio + counts.archives + counts.other;
  }
}

/**
 * What the timeline shows: photos and videos, or one of them, or one kind of the other files, or everything; an album
 * and a search, photos and videos alone. A choice with nothing to show is left out, unless it is the one chosen.
 */
export function ShowControl({
  value,
  counts,
  itemsOnly = false,
}: {
  /** What is shown now. */
  value: ShowFilter;
  /** How many of each kind there are; null where the timeline does not say (an album, a search). */
  counts: KindCounts | null;
  itemsOnly?: boolean;
}) {
  const { t, f } = useI18n();
  const { update } = useSettings();
  const [open, setOpen] = useState(false);
  const label = t.shows[value];
  const shown = SHOWS.filter(
    (choice) =>
      !(itemsOnly && choice.value !== "all" && choice.value !== "photos" && choice.value !== "videos") &&
      (choice.value === value || counts === null || countFor(counts, choice.value) > 0),
  );
  return (
    <Popover
      open={open}
      onClose={() => setOpen(false)}
      label={t.show}
      className="show-menu"
      trigger={
        <button
          type="button"
          className="btn btn-ghost btn-iconed"
          aria-expanded={open}
          aria-haspopup="dialog"
          aria-label={t.showLabel(label)}
          title={t.showLabel(label)}
          onClick={() => setOpen((wasOpen) => !wasOpen)}
        >
          <ListFilter size={16} strokeWidth={2} aria-hidden />
          <span className="btn-label">{label}</span>
          <ChevronDown size={16} strokeWidth={2} aria-hidden />
        </button>
      }
    >
      <div className="menu-title">{t.show}</div>
      <div role="menu" aria-label={t.show}>
        {shown.map((choice, index) => (
          <Fragment key={choice.value}>
            {choice.divider && index > 0 && <div className="menu-divider" />}
            <button
              type="button"
              role="menuitemradio"
              aria-checked={value === choice.value}
              className="menu-item menu-item-counted"
              onClick={() => {
                update({ show: choice.value });
                setOpen(false);
              }}
            >
              <span className="menu-check">
                {value === choice.value && <Check size={16} strokeWidth={2.5} aria-hidden />}
              </span>
              <span className="menu-label">{t.shows[choice.value]}</span>
              {counts && <span className="menu-count">{f.number(countFor(counts, choice.value))}</span>}
            </button>
          </Fragment>
        ))}
      </div>
      {!itemsOnly && (
        <>
          <div className="menu-divider" />
          <p className="menu-note">{t.showNote}</p>
        </>
      )}
    </Popover>
  );
}

const FIELDS: readonly SortField[] = ["taken", "modified", "added", "name", "size"];
const GROUPINGS: readonly GroupBy[] = ["day", "month"];

type OrderKey = "newest" | "oldest" | "az" | "za" | "largest" | "smallest";

function orderKeys(field: SortField): [desc: OrderKey, asc: OrderKey] {
  if (field === "name") {
    return ["za", "az"];
  }
  if (field === "size") {
    return ["largest", "smallest"];
  }
  return ["newest", "oldest"];
}

/** The order a field starts in: names from A, sizes from the largest, dates from the newest. */
function startingOrder(field: SortField, previous: SortField, order: SortOrder): SortOrder {
  if (field === "name") {
    return "asc";
  }
  if (field === "size") {
    return "desc";
  }
  return previous === "name" || previous === "size" ? "desc" : order;
}

export function SortControl() {
  const { t } = useI18n();
  const { settings, update } = useSettings();
  const [open, setOpen] = useState(false);
  const [descKey, ascKey] = orderKeys(settings.sort);
  const orderLabel = t.orders[settings.order === "desc" ? descKey : ascKey];
  // Only the dates group; name and size show one grid, and the grouping waits for a date again.
  const byDate = settings.sort !== "name" && settings.sort !== "size";
  return (
    <Popover
      open={open}
      onClose={() => setOpen(false)}
      label={t.sortBy}
      className="sort-menu"
      trigger={
        <button
          type="button"
          className="btn btn-ghost btn-iconed"
          aria-expanded={open}
          aria-haspopup="dialog"
          aria-label={t.sortLabel(t.sortFields[settings.sort], orderLabel)}
          title={t.sortLabel(t.sortFields[settings.sort], orderLabel)}
          onClick={() => setOpen((value) => !value)}
        >
          <ArrowDownWideNarrow size={16} strokeWidth={2} aria-hidden />
          <span className="btn-label">{t.sortFields[settings.sort]}</span>
          <ChevronDown size={16} strokeWidth={2} aria-hidden />
        </button>
      }
    >
      <div className="menu-title">{t.sortBy}</div>
      <div role="menu" aria-label={t.sortBy}>
        {FIELDS.map((field) => (
          <button
            key={field}
            type="button"
            role="menuitemradio"
            aria-checked={settings.sort === field}
            className="menu-item"
            onClick={() => {
              update({ sort: field, order: startingOrder(field, settings.sort, settings.order) });
              setOpen(false);
            }}
          >
            <span className="menu-check">{settings.sort === field && <Check size={16} strokeWidth={2.5} aria-hidden />}</span>
            <span className="menu-label">
              {t.sortFields[field]}
              <span className="menu-detail">{t.sortDetails[field]}</span>
            </span>
          </button>
        ))}
      </div>
      <div className="menu-divider" />
      <div className="menu-title">{t.order}</div>
      <div role="menu" aria-label={t.order}>
        {(["desc", "asc"] as const).map((order) => (
          <button
            key={order}
            type="button"
            role="menuitemradio"
            aria-checked={settings.order === order}
            className="menu-item"
            onClick={() => {
              update({ order });
              setOpen(false);
            }}
          >
            <span className="menu-check">{settings.order === order && <Check size={16} strokeWidth={2.5} aria-hidden />}</span>
            <span className="menu-label">{t.orders[order === "desc" ? descKey : ascKey]}</span>
          </button>
        ))}
      </div>
      <div className="menu-divider" />
      <div className="menu-title">{t.groupBy}</div>
      <div role="menu" aria-label={t.groupBy}>
        {GROUPINGS.map((groupBy) => (
          <button
            key={groupBy}
            type="button"
            role="menuitemradio"
            aria-checked={settings.groupBy === groupBy}
            className="menu-item"
            disabled={!byDate}
            onClick={() => {
              update({ groupBy });
              setOpen(false);
            }}
          >
            <span className="menu-check">{settings.groupBy === groupBy && <Check size={16} strokeWidth={2.5} aria-hidden />}</span>
            <span className="menu-label">{t.groupings[groupBy]}</span>
          </button>
        ))}
      </div>
      <p className="menu-note">{t.sortNote}</p>
    </Popover>
  );
}

export function SizeControl() {
  const { t } = useI18n();
  const { settings, update } = useSettings();
  return (
    <label className="size-control" title={t.thumbnailSize}>
      <Grid3x3 size={16} strokeWidth={2} aria-hidden />
      <input
        type="range"
        min={1}
        max={5}
        step={1}
        value={settings.thumbnailSize}
        aria-label={t.thumbnailSize}
        onChange={(event) => update({ thumbnailSize: Number(event.target.value) })}
      />
      <Grid2x2 size={16} strokeWidth={2} aria-hidden />
    </label>
  );
}
