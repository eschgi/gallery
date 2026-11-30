// The search window (docs/ui.md, Search): centered over any page, opened by Ctrl K or the sidebar's Search. It finds
// albums, photos and videos, and the files of the files folder, by names, folders, dates, cameras and kinds; the chips
// choose a kind, a filter read from the words (a month, a camera, PDF) narrows it with Tab, and the pane on the right
// shows the result chosen. Enter opens it, Ctrl Enter shows all results on a page of their own.

import { Copy, ExternalLink, FileSearch, Search, X } from "lucide-react";
import {
  createContext,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import type { AlbumSummary, FileEntry, ItemDetails, SearchOverview, SearchResults, TimelineEntry } from "../api/types";
import { FileKindIcon, typeLabel } from "../files/kinds";
import { Highlight } from "../components/Highlight";
import { useI18n } from "../i18n/i18n";
import { copyMessage } from "../folders/messages";
import { folderInWords } from "../receive/deliveries";
import { errorText, useBackend, useLibrary, useNavigation, useSettings, useToast } from "../state/app";
import { AlbumCover } from "../timeline/AlbumPicker";
import { findRanges, queryWords } from "./albumSearch";
import {
  cameraName,
  EMPTY_SEARCH,
  isEmptySearch,
  monthPeriod,
  SEARCH_KINDS,
  showOf,
  suggestionsFor,
  toFilter,
  tokenLabel,
  withoutWords,
  type SearchKind,
  type SearchState,
  type Suggestion,
} from "./query";
import "./search.css";

/** How many photos and videos the window lists; the page of results has them all. */
const ITEMS_LISTED = 24;
const ALBUMS_LISTED = 4;
const FILES_LISTED = 6;

type Entry =
  | { type: "suggestion"; suggestion: Suggestion }
  | { type: "recent"; text: string }
  | { type: "goto"; label: string; detail: string; run(): void }
  | { type: "album"; album: AlbumSummary }
  | { type: "item"; entry: TimelineEntry; day: string }
  | { type: "file"; file: FileEntry };

const pad = (value: number) => String(value).padStart(2, "0");

/** The month of a day, some years back: `2026-11`. */
function monthOf(today: Date, yearsBack = 0): string {
  return `${today.getFullYear() - yearsBack}-${pad(today.getMonth() + 1)}`;
}

/** Remembers a search for the window's Recent, the latest first. */
function useRemember() {
  const { settings, update } = useSettings();
  return (text: string) => {
    const trimmed = text.trim();
    if (trimmed === "") {
      return;
    }
    const recent = [trimmed, ...settings.recentSearches.filter((other) => other !== trimmed)].slice(0, 5);
    update({ recentSearches: recent });
  };
}

function ItemPreview({ id, onOpen, onTimeline }: { id: number; onOpen(): void; onTimeline(): void }) {
  const backend = useBackend();
  const { t, f } = useI18n();
  const [details, setDetails] = useState<ItemDetails | null>(null);
  useEffect(() => {
    let current = true;
    const timer = setTimeout(() => {
      backend.itemDetails(id).then(
        (value) => current && setDetails(value),
        () => undefined,
      );
    }, 80);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [backend, id]);
  const shown = details?.id === id ? details : null;
  return (
    <div className="palette-preview-body">
      <div className="palette-preview-picture">
        <img src={backend.thumbnailUrl(id, shown?.stamp ?? 0, "preview")} alt="" />
      </div>
      {shown && (
        <>
          <span className="palette-preview-name">{shown.fileName}</span>
          <span className="palette-preview-facts">{f.fullDate(shown.takenLocal)}, {f.time(shown.takenLocal)}</span>
          <span className="palette-preview-facts">
            {[
              shown.camera?.model ?? null,
              shown.durationMs ? f.duration(shown.durationMs) : null,
              f.bytes(shown.sizeBytes),
              shown.albums[0]?.name ?? null,
            ]
              .filter((part) => part !== null)
              .join(" · ")}
          </span>
        </>
      )}
      <div className="palette-preview-actions">
        <button type="button" className="btn btn-primary btn-sm" onClick={onOpen}>
          {shown?.kind === "video" ? t.play : t.open}
        </button>
        <button type="button" className="btn btn-outline btn-sm" onClick={onTimeline}>
          {t.showInTimeline}
        </button>
      </div>
    </div>
  );
}

function FilePreview({ file, onOpen, onShow }: { file: FileEntry; onOpen(): void; onShow(): void }) {
  const backend = useBackend();
  const { t, f } = useI18n();
  const toast = useToast();
  const [failed, setFailed] = useState<number | null>(null);
  const url = backend.fileThumbnailUrl(file.id, file.stamp, "preview");
  return (
    <div className="palette-preview-body">
      <div className="palette-preview-picture palette-preview-page">
        {url && failed !== file.id ? (
          <img src={url} alt="" onError={() => setFailed(file.id)} />
        ) : (
          <FileKindIcon name={file.name} kind={file.kind} size={48} />
        )}
      </div>
      <span className="palette-preview-name">{file.name}</span>
      <span className="palette-preview-facts">{t.fileFacts(typeLabel(t, file.name, file.kind), f.bytes(file.sizeBytes))}</span>
      <span className="palette-preview-facts" title={file.folder}>
        {t.addedWhen(f.when(file.addedAt), folderInWords(file.folder))}
      </span>
      <div className="palette-preview-actions">
        <button type="button" className="btn btn-primary btn-sm" onClick={onOpen}>
          {t.open}
        </button>
        <button type="button" className="btn btn-outline btn-sm" onClick={onShow}>
          {t.showInFolders}
        </button>
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          onClick={() =>
            backend.copyTo({ files: [file.id] }).then(
              (report) =>
                report &&
                toast.show({
                  message: copyMessage(t, report, { items: 0, files: 1, folders: 0 }),
                  tone: report.failed > 0 ? "error" : "info",
                }),
              (error: unknown) => toast.show({ message: errorText(t, error), tone: "error" }),
            )
          }
        >
          <Copy size={15} strokeWidth={2} aria-hidden />
          {t.copyTo}
        </button>
      </div>
    </div>
  );
}

function Section({ title, count, children }: { title: string; count?: number; children: ReactNode }) {
  const { f } = useI18n();
  return (
    <section className="palette-section">
      <h3>
        {title}
        {count !== undefined && <span className="palette-section-count"> · {f.number(count)}</span>}
      </h3>
      {children}
    </section>
  );
}

export function SearchPalette({ initial, onClose }: { initial?: SearchState; onClose(): void }) {
  const backend = useBackend();
  const { t, f } = useI18n();
  const { settings, update } = useSettings();
  const { albums } = useLibrary();
  const { navigate, scrollMemory } = useNavigation();
  const toast = useToast();
  const remember = useRemember();
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [search, setSearch] = useState<SearchState>(initial ?? EMPTY_SEARCH);
  const [overview, setOverview] = useState<SearchOverview | null>(null);
  const [results, setResults] = useState<{ key: string; results: SearchResults } | null>(null);
  const [active, setActive] = useState(0);
  // Today, as the window opened: This month, A year ago, the examples.
  const [today] = useState(() => new Date());
  const listId = useId();

  useEffect(() => {
    input.current?.focus();
    const previous = document.activeElement as HTMLElement | null;
    backend.searchOverview().then(setOverview, () => undefined);
    return () => previous?.focus?.();
  }, [backend]);

  const filter = useMemo(() => toFilter(search), [search]);
  const key = JSON.stringify([filter, search.kind]);
  const empty = isEmptySearch(search);
  useEffect(() => {
    if (empty) {
      return undefined;
    }
    let current = true;
    const timer = setTimeout(() => {
      backend.search({ filter, show: showOf(search.kind), limit: ITEMS_LISTED, fileLimit: ITEMS_LISTED }).then(
        (found) => current && setResults({ key, results: found }),
        () => undefined,
      );
    }, 120);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [backend, filter, search.kind, key, empty]);

  const found = !empty && results?.key === key ? results.results : null;
  const stale = !empty && results !== null && results.key !== key ? results.results : null;
  const shown = found ?? stale;
  const words = queryWords(search.text);
  const suggestions = useMemo(
    () => suggestionsFor(search.text, overview, search.kind, t, f),
    [search.text, overview, search.kind, t, f],
  );

  const goToResults = (state: SearchState = search, open: number | null = null) => {
    remember(state.text);
    navigate({ page: "search", search: state, open });
    onClose();
  };
  const showInTimeline = (itemId: number) => {
    scrollMemory.set(`timeline|${settings.sort}|${settings.order}|${settings.show}`, { key: itemId, offset: 120 });
    remember(search.text);
    navigate({ page: "timeline" });
    onClose();
  };
  const openFile = (file: FileEntry) => {
    remember(search.text);
    void backend.openFile(file.id).catch((error: unknown) => toast.show({ message: errorText(t, error), tone: "error" }));
  };
  const addSuggestion = (suggestion: Suggestion) => {
    setSearch((current) => ({
      text: withoutWords(current.text, suggestion.words),
      kind: suggestion.kind ?? current.kind,
      tokens: suggestion.token ? [...current.tokens, suggestion.token] : current.tokens,
    }));
    setActive(0);
    input.current?.focus();
  };

  // What the list holds, in the order the arrows go through it.
  const entries: Entry[] = [];
  if (empty) {
    for (const text of settings.recentSearches) {
      entries.push({ type: "recent", text });
    }
    if (overview) {
      const month = monthOf(today);
      const yearAgo = monthOf(today, 1);
      const count = (wanted: string) => overview.months.find((each) => each.month === wanted)?.count ?? 0;
      if (count(month) > 0) {
        entries.push({
          type: "goto",
          label: t.thisMonth,
          detail: t.periodCount(f.month(month), count(month)),
          run: () => goToResults({ ...EMPTY_SEARCH, tokens: [monthPeriod(month)] }),
        });
      }
      if (count(yearAgo) > 0) {
        entries.push({
          type: "goto",
          label: t.aYearAgo,
          detail: t.periodCount(f.month(yearAgo), count(yearAgo)),
          run: () => goToResults({ ...EMPTY_SEARCH, tokens: [monthPeriod(yearAgo)] }),
        });
      }
      if (overview.videos > 0) {
        entries.push({
          type: "goto",
          label: t.searchKinds.videos,
          detail: t.itemCount(overview.videos),
          run: () => goToResults({ ...EMPTY_SEARCH, kind: "videos" }),
        });
      }
      if (overview.files > 0) {
        entries.push({
          type: "goto",
          label: t.searchKinds.files,
          detail: t.fileCount(overview.files),
          run: () => {
            update({ show: "everything" });
            navigate({ page: "timeline" });
            onClose();
          },
        });
      }
    }
  } else {
    for (const suggestion of suggestions) {
      entries.push({ type: "suggestion", suggestion });
    }
    if (shown) {
      if (search.kind === "all" || search.kind === "albums") {
        for (const album of shown.albums.slice(0, search.kind === "albums" ? 12 : ALBUMS_LISTED)) {
          entries.push({ type: "album", album });
        }
      }
      if (search.kind !== "albums" && search.kind !== "files") {
        for (const group of shown.items) {
          for (const entry of group.items) {
            entries.push({ type: "item", entry, day: group.day ?? "" });
          }
        }
      }
      if (search.kind === "all" || search.kind === "files") {
        for (const file of shown.files.slice(0, search.kind === "files" ? 20 : FILES_LISTED)) {
          entries.push({ type: "file", file });
        }
      }
    }
  }
  const current = entries[Math.min(active, entries.length - 1)] ?? null;

  const choose = (entry: Entry) => {
    switch (entry.type) {
      case "suggestion":
        addSuggestion(entry.suggestion);
        return;
      case "recent":
        setSearch({ ...search, text: entry.text });
        setActive(0);
        return;
      case "goto":
        entry.run();
        return;
      case "album":
        remember(search.text);
        navigate({ page: "album", album: { kind: entry.album.kind, id: entry.album.id } });
        onClose();
        return;
      case "item":
        goToResults(search, entry.entry[0]);
        return;
      case "file":
        openFile(entry.file);
        onClose();
        return;
    }
  };

  useEffect(() => {
    list.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView?.({ block: "nearest" });
  }, [active]);

  const onKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onClose();
    } else if (event.key === "ArrowDown" || (event.key === "ArrowRight" && current?.type === "item")) {
      event.preventDefault();
      setActive((index) => Math.min(entries.length - 1, index + 1));
    } else if (event.key === "ArrowUp" || (event.key === "ArrowLeft" && current?.type === "item")) {
      event.preventDefault();
      setActive((index) => Math.max(0, index - 1));
    } else if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      if (!empty) {
        goToResults();
      }
    } else if (event.key === "Enter") {
      event.preventDefault();
      if (current) {
        choose(current);
      }
    } else if (event.key === "Tab" && !event.shiftKey) {
      const suggestion =
        current?.type === "suggestion" ? current.suggestion : (suggestions[0] ?? null);
      if (suggestion) {
        event.preventDefault();
        addSuggestion(suggestion);
      }
    } else if (event.key === "Backspace" && search.text === "" && (search.tokens.length > 0 || search.kind !== "all")) {
      event.preventDefault();
      setSearch((state) =>
        state.tokens.length > 0 ? { ...state, tokens: state.tokens.slice(0, -1) } : { ...state, kind: "all" },
      );
    }
  };

  const counts: Record<SearchKind, number> | null = shown
    ? {
        all: shown.albums.length + shown.photos + shown.videos + shown.files.length,
        albums: shown.albums.length,
        photos: shown.photos,
        videos: shown.videos,
        files: shown.files.length,
      }
    : null;
  const indexOf = (entry: Entry) => entries.indexOf(entry);
  const row = (entry: Entry, content: ReactNode, className = "palette-row") => {
    const index = indexOf(entry);
    return (
      <button
        type="button"
        key={index}
        className={className}
        data-active={index === active}
        data-index={index}
        onMouseEnter={() => setActive(index)}
        onClick={() => choose(entry)}
      >
        {content}
      </button>
    );
  };

  const albumRows = entries.filter((entry): entry is Extract<Entry, { type: "album" }> => entry.type === "album");
  const itemTiles = entries.filter((entry): entry is Extract<Entry, { type: "item" }> => entry.type === "item");
  const fileRows = entries.filter((entry): entry is Extract<Entry, { type: "file" }> => entry.type === "file");
  const suggestionRows = entries.filter((entry): entry is Extract<Entry, { type: "suggestion" }> => entry.type === "suggestion");
  const itemDays: { day: string; tiles: typeof itemTiles }[] = [];
  for (const tile of itemTiles) {
    const last = itemDays.at(-1);
    if (last && last.day === tile.day) {
      last.tiles.push(tile);
    } else {
      itemDays.push({ day: tile.day, tiles: [tile] });
    }
  }
  const nothing = shown !== null && found !== null && albumRows.length + itemTiles.length + fileRows.length === 0;
  const total = overview ? overview.photos + overview.videos : 0;
  const examples = {
    names: [...albums.folders.slice(0, 2), ...albums.own.slice(0, 1)].map((album) => album.name).slice(0, 3),
    dates: [f.month(monthOf(today)), f.month(monthOf(today, 1)), String(today.getFullYear() - 2)],
    cameras: (overview?.cameras ?? []).slice(0, 2).map((camera) => cameraName(camera.camera, camera.make)),
    kinds: [t.kindWords.videos, ...(overview?.extensions ?? []).slice(0, 2).map((each) => each.extension.toUpperCase())],
  };

  return (
    <div
      className="palette-backdrop"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="palette" role="dialog" aria-modal="true" aria-label={t.search}>
        <div className="palette-input">
          <Search size={18} strokeWidth={2} aria-hidden />
          {search.tokens.map((token, index) => (
            <span key={index} className="palette-token">
              {tokenLabel(token, f)}
              <button
                type="button"
                aria-label={t.removeFilter(tokenLabel(token, f))}
                title={t.removeFilter(tokenLabel(token, f))}
                onClick={() => setSearch((state) => ({ ...state, tokens: state.tokens.filter((_, other) => other !== index) }))}
              >
                <X size={13} strokeWidth={2.25} aria-hidden />
              </button>
            </span>
          ))}
          <input
            ref={input}
            type="text"
            value={search.text}
            placeholder={search.tokens.length > 0 ? "" : t.searchPlaceholder}
            aria-label={t.searchPlaceholder}
            role="combobox"
            aria-controls={listId}
            aria-expanded
            aria-autocomplete="list"
            spellCheck={false}
            onChange={(event) => {
              setSearch({ ...search, text: event.target.value });
              setActive(0);
            }}
            onKeyDown={onKey}
          />
          <kbd className="palette-key">{t.keyNames.esc}</kbd>
        </div>
        <div className="palette-chips" role="radiogroup" aria-label={t.search}>
          {SEARCH_KINDS.map((kind) => (
            <button
              key={kind}
              type="button"
              role="radio"
              aria-checked={search.kind === kind}
              className="palette-chip"
              onClick={() => {
                setSearch({ ...search, kind });
                setActive(0);
                input.current?.focus();
              }}
            >
              {t.searchKinds[kind]}
              {counts && <span className="palette-chip-count">{f.number(counts[kind])}</span>}
            </button>
          ))}
        </div>
        <div className="palette-body">
          <div className="palette-list" ref={list} id={listId}>
            {empty ? (
              <>
                {settings.recentSearches.length > 0 && (
                  <Section title={t.recentSearches}>
                    {entries
                      .filter((entry): entry is Extract<Entry, { type: "recent" }> => entry.type === "recent")
                      .map((entry) =>
                        row(
                          entry,
                          <>
                            <Search size={15} strokeWidth={2} aria-hidden />
                            <span className="palette-row-name">{entry.text}</span>
                          </>,
                        ),
                      )}
                  </Section>
                )}
                {entries.some((entry) => entry.type === "goto") && (
                  <Section title={t.goTo}>
                    {entries
                      .filter((entry): entry is Extract<Entry, { type: "goto" }> => entry.type === "goto")
                      .map((entry) =>
                        row(
                          entry,
                          <>
                            <span className="palette-row-name">{entry.label}</span>
                            <span className="palette-row-detail">{entry.detail}</span>
                          </>,
                        ),
                      )}
                  </Section>
                )}
                <Section title={t.searchBy}>
                  <div className="palette-examples">
                    {(
                      [
                        [t.searchByName, examples.names],
                        [t.searchByDate, examples.dates],
                        [t.searchByCamera, examples.cameras],
                        [t.searchByKind, examples.kinds],
                      ] as const
                    ).map(([label, values]) =>
                      values.length > 0 ? (
                        <div key={label} className="palette-example">
                          <span className="palette-example-label">{label}</span>
                          <span className="palette-example-values">
                            {values.map((value) => (
                              <button
                                key={value}
                                type="button"
                                className="palette-example-value"
                                onClick={() => {
                                  setSearch({ ...search, text: value });
                                  input.current?.focus();
                                }}
                              >
                                {value}
                              </button>
                            ))}
                          </span>
                        </div>
                      ) : null,
                    )}
                  </div>
                </Section>
                {overview && (
                  <p className="palette-footnote">{t.searchFooter(total, overview.albums, overview.files)}</p>
                )}
              </>
            ) : (
              <>
                {suggestionRows.length > 0 && (
                  <Section title={t.filters}>
                    {suggestionRows.map((entry) =>
                      row(
                        entry,
                        <>
                          <span className="palette-filter">{entry.suggestion.label}</span>
                          <span className="palette-row-detail">{entry.suggestion.detail}</span>
                          <kbd className="palette-key palette-row-key">{t.keyNames.tab}</kbd>
                        </>,
                      ),
                    )}
                  </Section>
                )}
                {albumRows.length > 0 && (
                  <Section title={t.albumsSection} count={shown?.albums.length}>
                    {albumRows.map((entry) =>
                      row(
                        entry,
                        <>
                          <AlbumCover album={entry.album} size="row" />
                          <span className="palette-row-text">
                            <span className="palette-row-name">
                              <Highlight text={entry.album.name} ranges={findRanges(entry.album.name, words)} />
                            </span>
                            <span className="palette-row-detail">
                              {[
                                entry.album.path ?? null,
                                t.itemCount(entry.album.itemCount),
                                f.span(entry.album.firstDay, entry.album.lastDay),
                              ]
                                .filter((part) => part !== null)
                                .join(" · ")}
                            </span>
                          </span>
                        </>,
                      ),
                    )}
                  </Section>
                )}
                {itemDays.length > 0 && (
                  <Section title={t.itemsSection} count={search.kind === "photos" ? shown?.photos : search.kind === "videos" ? shown?.videos : (shown?.photos ?? 0) + (shown?.videos ?? 0)}>
                    {itemDays.map((day) => (
                      <div key={day.day} className="palette-day">
                        <span className="palette-day-label">{day.day ? f.dayHeading(day.day) : ""}</span>
                        <div className="palette-tiles">
                          {day.tiles.map((tile) =>
                            row(
                              tile,
                              <>
                                <img src={backend.thumbnailUrl(tile.entry[0], tile.entry[5], "grid")} alt="" loading="lazy" />
                                {tile.entry[2] === 1 && <span className="palette-tile-duration">{f.duration(tile.entry[3])}</span>}
                              </>,
                              "palette-tile",
                            ),
                          )}
                        </div>
                      </div>
                    ))}
                  </Section>
                )}
                {fileRows.length > 0 && (
                  <Section title={t.filesSection} count={shown?.files.length}>
                    {fileRows.map((entry) =>
                      row(
                        entry,
                        <>
                          <span className="palette-file-icon">
                            <FileKindIcon name={entry.file.name} kind={entry.file.kind} size={18} />
                          </span>
                          <span className="palette-row-text">
                            <span className="palette-row-name">
                              <Highlight text={entry.file.name} ranges={findRanges(entry.file.name, words)} />
                            </span>
                            <span className="palette-row-detail">
                              {t.fileFacts(typeLabel(t, entry.file.name, entry.file.kind), f.bytes(entry.file.sizeBytes))} ·{" "}
                              {folderInWords(entry.file.folder)}
                            </span>
                          </span>
                        </>,
                      ),
                    )}
                  </Section>
                )}
                {nothing && (
                  <div className="palette-nothing">
                    <FileSearch size={28} strokeWidth={1.75} aria-hidden />
                    <span className="palette-nothing-title">{t.nothingFound(search.text.trim() || search.tokens.map((token) => tokenLabel(token, f)).join(", "))}</span>
                    <span className="palette-row-detail">{t.nothingFoundDetail}</span>
                  </div>
                )}
              </>
            )}
          </div>
          {current && (current.type === "item" || current.type === "file" || current.type === "album") && (
            <aside className="palette-preview">
              {current.type === "item" && (
                <ItemPreview
                  id={current.entry[0]}
                  onOpen={() => goToResults(search, current.entry[0])}
                  onTimeline={() => showInTimeline(current.entry[0])}
                />
              )}
              {current.type === "file" && (
                <FilePreview
                  file={current.file}
                  onOpen={() => openFile(current.file)}
                  onShow={() => {
                    remember(search.text);
                    navigate({ page: "folders", folder: current.file.folderId, select: { files: [current.file.id] } });
                    onClose();
                  }}
                />
              )}
              {current.type === "album" && (
                <div className="palette-preview-body">
                  <AlbumCover album={current.album} size="card" />
                  <span className="palette-preview-name">{current.album.name}</span>
                  <span className="palette-preview-facts">{t.itemCount(current.album.itemCount)}</span>
                  <div className="palette-preview-actions">
                    <button type="button" className="btn btn-primary btn-sm" onClick={() => choose(current)}>
                      {t.open}
                    </button>
                  </div>
                </div>
              )}
            </aside>
          )}
        </div>
        <footer className="palette-footer">
          <span>
            <kbd className="palette-key">↑</kbd>
            <kbd className="palette-key">↓</kbd> {t.keyChoose}
          </span>
          <span>
            <kbd className="palette-key">{t.keyNames.enter}</kbd> {current?.type === "file" ? t.keyOpenInProgram : t.keyOpen}
          </span>
          {suggestions.length > 0 ? (
            <span>
              <kbd className="palette-key">{t.keyNames.tab}</kbd> {t.keyAddFilter}
            </span>
          ) : search.tokens.length > 0 ? (
            <span>
              <kbd className="palette-key">{t.keyNames.backspace}</kbd> {t.keyRemoveFilter}
            </span>
          ) : null}
          <span className="palette-footer-spacer" />
          {empty ? (
            <span>{t.anyPage}</span>
          ) : (
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => goToResults()}>
              <ExternalLink size={15} strokeWidth={2} aria-hidden />
              {t.showAllResults}
              <kbd className="palette-key">{t.keyNames.ctrlEnter}</kbd>
            </button>
          )}
        </footer>
      </div>
    </div>
  );
}


/** Opens the search window, from any page: empty, or with a search to change. */
export const PaletteContext = createContext<((initial?: SearchState) => void) | null>(null);

export function usePalette(): (initial?: SearchState) => void {
  const open = useContext(PaletteContext);
  if (open === null) {
    throw new Error("usePalette is used outside its provider");
  }
  return open;
}
