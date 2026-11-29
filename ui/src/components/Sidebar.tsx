// The sidebar: Search albums (Ctrl K), Timeline, Albums, the recent albums, the library's state and Settings.

import {
  ArrowRight,
  BookImage,
  CircleCheck,
  Folder,
  Image as ImageIcon,
  Images,
  LoaderCircle,
  Pause,
  Play,
  Plus,
  Search,
  Settings as SettingsIcon,
  Smartphone,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import type { AlbumSummary } from "../api/types";
import { useI18n } from "../i18n/i18n";
import { findRanges, queryWords, searchAlbums, type AlbumMatch } from "../search/albumSearch";
import {
  errorText,
  useBackend,
  useIndexStatus,
  useLibrary,
  useNavigation,
  useSettings,
  useToast,
} from "../state/app";
import { useReceive } from "../state/receive";
import { AlbumCover } from "../timeline/AlbumPicker";
import { NameDialog } from "./Dialog";
import { Highlight } from "./Highlight";

const RESULTS = 6;

/** The albums the search goes through: one's own, and those from folders that are not hidden. */
export function searchableAlbums(own: readonly AlbumSummary[], folders: readonly AlbumSummary[], folderAlbums: boolean) {
  return [...own, ...(folderAlbums ? folders.filter((album) => !album.hidden) : [])];
}

function AlbumSearch({ query, onQuery }: { query: string; onQuery(query: string): void }) {
  const { t, f } = useI18n();
  const { albums } = useLibrary();
  const { settings } = useSettings();
  const { route, navigate } = useNavigation();
  const input = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const [focused, setFocused] = useState(false);
  const [active, setActive] = useState(0);
  const onAlbumsPage = route.page === "albums";

  useEffect(() => {
    const key = (event: globalThis.KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && (event.key === "k" || event.key === "K")) {
        event.preventDefault();
        input.current?.focus();
        input.current?.select();
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);

  const matches = useMemo<AlbumMatch[]>(() => {
    if (queryWords(query).length === 0) {
      return [];
    }
    return searchAlbums(searchableAlbums(albums.own, albums.folders, settings.folderAlbums), query, (album) =>
      album.firstDay && album.lastDay ? f.monthWords(album.firstDay, album.lastDay) : "",
    );
  }, [albums, query, settings.folderAlbums, f]);

  const open = focused && !onAlbumsPage && queryWords(query).length > 0;
  const shown = matches.slice(0, RESULTS);
  const rows = shown.length + 1;
  const activeRow = Math.min(active, rows - 1);

  const openAlbum = (album: AlbumSummary) => {
    navigate({ page: "album", album: { kind: album.kind, id: album.id } });
    onQuery("");
    input.current?.blur();
  };
  const showAll = () => {
    navigate({ page: "albums", tab: "all" });
    input.current?.blur();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      if (query) {
        onQuery("");
      } else {
        input.current?.blur();
      }
      return;
    }
    if (!open) {
      return;
    }
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActive((activeRow + 1) % rows);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive((activeRow - 1 + rows) % rows);
    } else if (event.key === "Enter") {
      event.preventDefault();
      const match = shown[activeRow];
      if (match) {
        openAlbum(match.album);
      } else {
        showAll();
      }
    }
  };

  const words = queryWords(query);
  return (
    <div
      className="album-search"
      ref={box}
      onBlur={(event) => {
        if (!box.current?.contains(event.relatedTarget as Node | null)) {
          setFocused(false);
        }
      }}
    >
      <label className="field search-field">
        <Search size={16} strokeWidth={2} aria-hidden />
        <span className="visually-hidden">{t.searchAlbums}</span>
        <input
          ref={input}
          type="search"
          value={query}
          placeholder={t.searchAlbums}
          onChange={(event) => {
            onQuery(event.target.value);
            setActive(0);
          }}
          onFocus={() => setFocused(true)}
          onKeyDown={onKeyDown}
          role="combobox"
          aria-expanded={open}
          aria-controls="album-search-results"
          aria-activedescendant={open ? `album-search-${activeRow}` : undefined}
          aria-autocomplete="list"
        />
        {query ? (
          <button
            type="button"
            className="search-clear"
            aria-label={t.clearSearch}
            title={t.clearSearch}
            onClick={() => {
              onQuery("");
              input.current?.focus();
            }}
          >
            <X size={14} strokeWidth={2.25} aria-hidden />
          </button>
        ) : (
          <kbd className="search-hint">{t.searchShortcut}</kbd>
        )}
      </label>
      {open && (
        <div className="search-results" id="album-search-results" role="listbox" aria-label={t.albumsFound}>
          <div className="menu-title">{t.albumsFound}</div>
          {shown.map((match, index) => {
            const parentRanges = match.album.parentPath ? findRanges(match.album.parentPath, words) : [];
            return (
              <button
                key={`${match.album.kind}:${match.album.id}`}
                id={`album-search-${index}`}
                type="button"
                role="option"
                aria-selected={activeRow === index}
                className="search-row"
                data-active={activeRow === index || undefined}
                onMouseEnter={() => setActive(index)}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => openAlbum(match.album)}
              >
                <AlbumCover album={match.album} size="row" />
                <span className="search-row-text">
                  <span className="search-row-name">
                    <Highlight text={match.album.name} ranges={match.nameRanges} />
                  </span>
                  <span className="search-row-meta">
                    {match.album.kind === "folder" && match.album.parentPath ? (
                      <>
                        <Folder size={13} strokeWidth={2} aria-hidden />
                        <span className="search-row-path">
                          <Highlight text={match.album.parentPath} ranges={parentRanges} />
                        </span>
                      </>
                    ) : (
                      t.albumMeta(match.album.itemCount, f.span(match.album.firstDay, match.album.lastDay))
                    )}
                  </span>
                </span>
              </button>
            );
          })}
          {shown.length === 0 && <p className="search-empty">{t.noAlbumMatches(query.trim())}</p>}
          <div className="menu-divider" />
          <button
            type="button"
            id={`album-search-${shown.length}`}
            role="option"
            aria-selected={activeRow === shown.length}
            className="search-all"
            data-active={activeRow === shown.length || undefined}
            onMouseEnter={() => setActive(shown.length)}
            onMouseDown={(event) => event.preventDefault()}
            onClick={showAll}
          >
            {matches.length > 0 ? t.showAllInAlbums(matches.length) : t.openAlbums}
            <ArrowRight size={15} strokeWidth={2} aria-hidden />
          </button>
        </div>
      )}
    </div>
  );
}

function NavRow({
  icon,
  label,
  count,
  dot,
  active,
  onClick,
}: {
  icon: ReactNode;
  label: string;
  count?: string;
  /** A green dot that says the page's thing is on, with its words for a screen reader. */
  dot?: string;
  active: boolean;
  onClick(): void;
}) {
  return (
    <button type="button" className="nav-row" aria-current={active ? "page" : undefined} onClick={onClick}>
      <span className="nav-icon">{icon}</span>
      <span className="nav-label">{label}</span>
      {count && <span className="nav-count">{count}</span>}
      {dot && <span className="nav-dot" role="img" aria-label={dot} title={dot} />}
    </button>
  );
}

function IndexingCard() {
  const backend = useBackend();
  const { t } = useI18n();
  const { status, set } = useIndexStatus();
  const { folders } = useLibrary();
  const { settings } = useSettings();
  const toast = useToast();

  const pause = (paused: boolean) => {
    backend.pauseIndexing(paused).then(set, (error: unknown) => toast.show({ message: errorText(t, error), tone: "error" }));
  };

  if (status.state === "idle") {
    const items = folders.reduce((sum, folder) => sum + folder.itemCount, 0);
    return (
      <div className="index-card" data-state="idle">
        <div className="index-head">
          <CircleCheck size={16} strokeWidth={2} aria-hidden />
          <span className="index-title">{t.upToDate}</span>
        </div>
        <p className="index-line">{t.libraryItems(items, folders.length)}</p>
        {settings.watchFolders && <p className="index-line index-quiet">{t.watching}</p>}
      </div>
    );
  }

  const thumbnails = status.state === "thumbnails";
  const done = thumbnails ? status.thumbnailsDone : status.itemsRead;
  const total = thumbnails ? status.thumbnailsTotal : status.itemsTotal;
  const fraction = total > 0 ? Math.min(1, done / total) : 0;
  const paused = status.state === "paused";
  const title = paused ? t.paused : thumbnails ? t.makingThumbnails : t.indexing;
  let detail: string | null = null;
  if (paused) {
    detail = status.pausedReason === "battery" ? t.pausedOnBattery : t.pausedByUser;
  } else if (status.state === "scanning" && status.currentFolder) {
    detail = t.lookingIn(status.currentFolder);
  } else if (status.state === "reading" && status.currentFolder) {
    detail = t.readingFolder(status.currentFolder);
  }

  return (
    <div className="index-card" data-state={status.state}>
      <div className="index-head">
        {paused ? (
          <Pause size={16} strokeWidth={2} aria-hidden />
        ) : (
          <LoaderCircle size={16} strokeWidth={2} className="spin" aria-hidden />
        )}
        <span className="index-title">{title}</span>
        {status.pausedReason !== "battery" && (
          <button
            type="button"
            className="icon-btn icon-btn-sm index-pause"
            aria-label={paused ? t.resumeIndexing : t.pauseIndexing}
            title={paused ? t.resumeIndexing : t.pauseIndexing}
            onClick={() => pause(!paused)}
          >
            {paused ? (
              <Play size={14} strokeWidth={2.25} fill="currentColor" aria-hidden />
            ) : (
              <Pause size={14} strokeWidth={2.25} fill="currentColor" aria-hidden />
            )}
          </button>
        )}
      </div>
      <p className="index-line">
        {status.state === "scanning"
          ? t.itemsFound(status.itemsTotal)
          : thumbnails
            ? t.thumbnailsOf(done, total)
            : t.itemsOf(done, total)}
      </p>
      {status.state !== "scanning" && (
        <div className="index-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(fraction * 100)} aria-label={title}>
          <span style={{ width: `${fraction * 100}%` }} />
        </div>
      )}
      {detail && (
        <p className="index-line index-quiet index-path" title={detail}>
          {detail}
        </p>
      )}
    </div>
  );
}

export function Sidebar({ query, onQuery }: { query: string; onQuery(query: string): void }) {
  const backend = useBackend();
  const { t, f } = useI18n();
  const { albums, folders, reloadAlbums } = useLibrary();
  const { settings } = useSettings();
  const { route, navigate } = useNavigation();
  const { status: receiving } = useReceive();
  const toast = useToast();
  const [naming, setNaming] = useState(false);

  const items = folders.reduce((sum, folder) => sum + folder.itemCount, 0);
  const albumCount = albums.own.length + (settings.folderAlbums ? albums.folders.filter((album) => !album.hidden).length : 0);
  const recent = useMemo(
    () => [...albums.own].sort((a, b) => (b.changedAt ?? "").localeCompare(a.changedAt ?? "")).slice(0, 4),
    [albums.own],
  );

  return (
    <aside className="sidebar">
      <div className="sidebar-brand">
        <span className="brand-mark">
          <ImageIcon size={17} strokeWidth={2.25} aria-hidden />
        </span>
        <span className="brand-name">Gallery</span>
      </div>
      <AlbumSearch query={query} onQuery={onQuery} />
      <nav className="sidebar-nav">
        <NavRow
          icon={<Images size={18} strokeWidth={2} />}
          label={t.timeline}
          count={items > 0 ? f.number(items) : undefined}
          active={route.page === "timeline"}
          onClick={() => navigate({ page: "timeline" })}
        />
        <NavRow
          icon={<BookImage size={18} strokeWidth={2} />}
          label={t.albums}
          count={albumCount > 0 ? f.number(albumCount) : undefined}
          active={route.page === "albums" || route.page === "album"}
          onClick={() => navigate({ page: "albums", tab: "all" })}
        />
        <NavRow
          icon={<Smartphone size={18} strokeWidth={2} />}
          label={t.fromPhone}
          dot={receiving?.state === "on" ? t.receivingState.on : undefined}
          active={route.page === "receive"}
          onClick={() => navigate({ page: "receive" })}
        />
      </nav>
      <div className="sidebar-recent">
        <div className="sidebar-heading">
          <span>{t.recentAlbums}</span>
          <button
            type="button"
            className="icon-btn icon-btn-sm"
            aria-label={t.newAlbum}
            title={t.newAlbum}
            onClick={() => setNaming(true)}
          >
            <Plus size={16} strokeWidth={2} aria-hidden />
          </button>
        </div>
        {recent.map((album) => (
          <button
            key={album.id}
            type="button"
            className="sidebar-album"
            aria-current={route.page === "album" && route.album.kind === "own" && route.album.id === album.id ? "page" : undefined}
            onClick={() => navigate({ page: "album", album: { kind: "own", id: album.id } })}
          >
            <AlbumCover album={album} size="chip" />
            <span>{album.name}</span>
          </button>
        ))}
      </div>
      <div className="sidebar-spacer" />
      <IndexingCard />
      <NavRow
        icon={<SettingsIcon size={18} strokeWidth={2} />}
        label={t.settings}
        active={route.page === "settings"}
        onClick={() => navigate({ page: "settings" })}
      />
      {naming && (
        <NameDialog
          title={t.newAlbum}
          initial=""
          confirmLabel={t.create}
          onCancel={() => setNaming(false)}
          onSubmit={(name) => {
            setNaming(false);
            backend.createAlbum(name, []).then(
              (album) => {
                reloadAlbums();
                navigate({ page: "album", album: { kind: "own", id: album.id } });
              },
              (error: unknown) => toast.show({ message: errorText(t, error), tone: "error" }),
            );
          }}
        />
      )}
    </aside>
  );
}
