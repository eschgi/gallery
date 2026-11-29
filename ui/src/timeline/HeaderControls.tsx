// The timeline's controls in its top bar: Show, the sort with its grouping, and the thumbnail size.

import { Check, ChevronDown, Grid2x2, Grid3x3 } from "lucide-react";
import { useState } from "react";
import type { GroupBy, ShowFilter, SortField, SortOrder } from "../api/types";
import { Popover } from "../components/Popover";
import { useI18n } from "../i18n/i18n";
import { useSettings } from "../state/app";

export function ShowControl() {
  const { t } = useI18n();
  const { settings, update } = useSettings();
  const options: { value: ShowFilter; label: string }[] = [
    { value: "all", label: t.showAll },
    { value: "photos", label: t.showPhotos },
    { value: "videos", label: t.showVideos },
  ];
  return (
    <div className="segmented" role="group" aria-label={t.show}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={settings.show === option.value}
          onClick={() => update({ show: option.value })}
        >
          {option.label}
        </button>
      ))}
    </div>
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
          className="btn btn-ghost"
          aria-expanded={open}
          aria-haspopup="dialog"
          aria-label={t.sortLabel(t.sortFields[settings.sort], orderLabel)}
          title={t.sortLabel(t.sortFields[settings.sort], orderLabel)}
          onClick={() => setOpen((value) => !value)}
        >
          {t.sortFields[settings.sort]}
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
