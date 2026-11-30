// Add to album: find one of one's own albums or name a new one. Albums from folders are not offered: they follow their
// folder, and Copy to… puts items into one.

import { Image as ImageIcon, Plus } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import type { AlbumSummary } from "../api/types";
import { Highlight } from "../components/Highlight";
import { Popover } from "../components/Popover";
import { useI18n } from "../i18n/i18n";
import { foldText, findRanges, queryWords } from "../search/albumSearch";
import { errorText, useBackend, useLibrary, useNavigation, useToast } from "../state/app";

export function AlbumCover({ album, size }: { album: AlbumSummary; size: "row" | "card" | "chip" }) {
  const backend = useBackend();
  const [failed, setFailed] = useState(false);
  if (album.coverItemId === null || failed) {
    return (
      <span className={`album-cover album-cover-${size} album-cover-empty`}>
        <ImageIcon size={size === "card" ? 28 : 16} strokeWidth={1.75} aria-hidden />
      </span>
    );
  }
  return (
    <span className={`album-cover album-cover-${size}`}>
      <img
        src={backend.thumbnailUrl(album.coverItemId, album.coverStamp ?? 0, size === "card" ? "preview" : "grid")}
        alt=""
        decoding="async"
        draggable={false}
        onError={() => setFailed(true)}
      />
    </span>
  );
}

function byChange(a: AlbumSummary, b: AlbumSummary): number {
  return (b.changedAt ?? "").localeCompare(a.changedAt ?? "");
}

/** The picker's find field and list, for a popover or a menu's submenu. */
export function AlbumPickerContent({
  itemIds,
  suggestedName,
  onAdded,
  close,
}: {
  itemIds: readonly number[];
  suggestedName: string;
  onAdded(): void;
  close(): void;
}) {
  const backend = useBackend();
  const { t, f } = useI18n();
  const { albums, reloadAlbums } = useLibrary();
  const { navigate } = useNavigation();
  const toast = useToast();
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  // The list as it was when the picker opened: it does not reorder itself while the user looks at it.
  const [own] = useState(() => [...albums.own].sort(byChange));

  useEffect(() => {
    input.current?.focus();
  }, []);

  const typed = query.trim();
  const matches = useMemo(() => {
    const words = queryWords(query);
    if (words.length === 0) {
      return own.map((album) => ({ album, ranges: [] as ReturnType<typeof findRanges> }));
    }
    const found = own
      .filter((album) => {
        const name = foldText(album.name);
        return words.every((word) => name.includes(word));
      })
      .map((album) => ({ album, ranges: findRanges(album.name, words) }));
    // An album of exactly that name comes first.
    const wanted = foldText(query.trim());
    return [
      ...found.filter((match) => foldText(match.album.name) === wanted),
      ...found.filter((match) => foldText(match.album.name) !== wanted),
    ];
  }, [own, query]);

  const rows = matches.length + 1;
  const activeRow = Math.min(active, rows - 1);

  const finish = (album: AlbumSummary) => {
    toast.show({
      message: t.added(itemIds.length, album.name),
      action: { label: t.openAlbum, run: () => navigate({ page: "album", album: { kind: "own", id: album.id } }) },
    });
    reloadAlbums();
    onAdded();
    close();
  };

  const fail = (error: unknown) => {
    setBusy(false);
    toast.show({ message: errorText(t, error), tone: "error" });
  };

  const choose = (row: number) => {
    if (busy) {
      return;
    }
    const match = row === 0 ? null : matches[row - 1];
    if (row !== 0 && !match) {
      return;
    }
    setBusy(true);
    const request = match
      ? backend.addToAlbum(match.album.id, [...itemIds])
      : backend.createAlbum(typed || suggestedName, [...itemIds]);
    request.then(finish, fail);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActive((activeRow + 1) % rows);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive((activeRow - 1 + rows) % rows);
    } else if (event.key === "Enter") {
      event.preventDefault();
      choose(activeRow);
    }
  };

  return (
    <div className="picker">
      <div className="picker-title">{t.addItemsTo(itemIds.length)}</div>
      <label className="field picker-search">
        <span className="visually-hidden">{t.findOrName}</span>
        <input
          ref={input}
          type="text"
          value={query}
          placeholder={t.findOrName}
          onChange={(event) => {
            setQuery(event.target.value);
            // What is typed picks the first album it finds, else a new album of that name.
            setActive(event.target.value.trim() ? 1 : 0);
          }}
          onKeyDown={onKeyDown}
          role="combobox"
          aria-expanded
          aria-controls="album-picker-list"
          aria-activedescendant={`album-picker-${activeRow}`}
        />
      </label>
      <div className="picker-list" id="album-picker-list" role="listbox" aria-label={t.addToAlbum}>
        <button
          type="button"
          id="album-picker-0"
          role="option"
          aria-selected={activeRow === 0}
          className="picker-row picker-new"
          data-active={activeRow === 0 || undefined}
          onMouseEnter={() => setActive(0)}
          onClick={() => choose(0)}
        >
          <span className="picker-new-icon">
            <Plus size={20} strokeWidth={2} aria-hidden />
          </span>
          <span className="picker-text">
            <span className="picker-name">{typed ? t.newAlbumNamed(typed) : t.newAlbum}</span>
            <span className="picker-meta">{typed ? t.madeWith(itemIds.length) : suggestedName}</span>
          </span>
        </button>
        <div className="menu-divider" />
        <div className="picker-albums">
          {matches.map((match, index) => (
            <button
              key={match.album.id}
              type="button"
              id={`album-picker-${index + 1}`}
              role="option"
              aria-selected={activeRow === index + 1}
              className="picker-row"
              data-active={activeRow === index + 1 || undefined}
              onMouseEnter={() => setActive(index + 1)}
              onClick={() => choose(index + 1)}
            >
              <AlbumCover album={match.album} size="row" />
              <span className="picker-text">
                <span className="picker-name">
                  <Highlight text={match.album.name} ranges={match.ranges} />
                </span>
                <span className="picker-meta">
                  {t.albumMeta(match.album.itemCount, f.span(match.album.firstDay, match.album.lastDay))}
                </span>
              </span>
            </button>
          ))}
          {matches.length === 0 && (
            <p className="picker-empty">{typed ? t.noneOfYours(typed) : t.noAlbumsYet}</p>
          )}
        </div>
      </div>
      <p className="picker-hint">{t.folderHint}</p>
    </div>
  );
}

export function AlbumPicker({
  itemIds,
  suggestedName,
  onAdded,
  trigger,
  align = "end",
}: {
  itemIds: readonly number[];
  suggestedName: string;
  onAdded(): void;
  trigger(open: boolean, toggle: () => void): ReactNode;
  align?: "start" | "end";
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  return (
    <Popover
      open={open}
      onClose={() => setOpen(false)}
      align={align}
      className="picker-popover"
      label={t.addToAlbum}
      trigger={trigger(open, () => setOpen((value) => !value))}
    >
      <AlbumPickerContent itemIds={itemIds} suggestedName={suggestedName} onAdded={onAdded} close={() => setOpen(false)} />
    </Popover>
  );
}
