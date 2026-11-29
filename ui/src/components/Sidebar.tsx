// The sidebar: Search (Ctrl K, the search window), Timeline, Albums, Files, From phone, the recent albums, the
// library's state and Settings.

import {
  BookImage,
  CircleCheck,
  FileText,
  Image as ImageIcon,
  Images,
  LoaderCircle,
  Pause,
  Play,
  Plus,
  Search,
  Settings as SettingsIcon,
  Smartphone,
} from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useI18n } from "../i18n/i18n";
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

/** The sidebar's way into the search window, which Ctrl K opens from any page too. */
function SearchButton({ onSearch }: { onSearch(): void }) {
  const { t } = useI18n();
  return (
    <button type="button" className="sidebar-search" onClick={onSearch}>
      <Search size={16} strokeWidth={2} aria-hidden />
      <span className="sidebar-search-label">{t.search}</span>
      <kbd className="sidebar-search-key">{t.searchShortcut}</kbd>
    </button>
  );
}

function NavRow({
  icon,
  label,
  count,
  countLabel,
  dot,
  active,
  onClick,
}: {
  icon: ReactNode;
  label: string;
  count?: string;
  /** What the count stands for, where it is no plain number of things: a program waiting. */
  countLabel?: string;
  /** A green dot that says the page's thing is on, with its words for a screen reader. */
  dot?: string;
  active: boolean;
  onClick(): void;
}) {
  return (
    <button type="button" className="nav-row" aria-current={active ? "page" : undefined} onClick={onClick}>
      <span className="nav-icon">{icon}</span>
      <span className="nav-label">{label}</span>
      {count &&
        (countLabel ? (
          <span className="nav-badge" role="img" aria-label={countLabel} title={countLabel}>
            {count}
          </span>
        ) : (
          <span className="nav-count">{count}</span>
        ))}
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

/** How many files the files folder holds, counted again when what arrived changes. */
function useFileCount(): number {
  const backend = useBackend();
  const { status } = useReceive();
  // What arrived, kept or deleted, as one text: when it changes, the folder is counted again.
  const received = `${status?.receivedThisWeek ?? 0}|${status?.received.map((file) => `${file.id}:${file.place}`).join("|") ?? ""}`;
  const [count, setCount] = useState<{ received: string; count: number } | null>(null);
  useEffect(() => {
    let current = true;
    backend.files().then(
      (list) => current && setCount({ received, count: list.files.length }),
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [backend, received]);
  return count?.count ?? 0;
}

export function Sidebar({ onSearch }: { onSearch(): void }) {
  const backend = useBackend();
  const { t, f } = useI18n();
  const { albums, folders, reloadAlbums } = useLibrary();
  const { settings } = useSettings();
  const { route, navigate } = useNavigation();
  const { status: receiving } = useReceive();
  const toast = useToast();
  const [naming, setNaming] = useState(false);

  const items = folders.reduce((sum, folder) => sum + folder.itemCount, 0);
  const held = receiving?.received.filter((file) => file.place === "held").length ?? 0;
  const files = useFileCount();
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
      <SearchButton onSearch={onSearch} />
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
          icon={<FileText size={18} strokeWidth={2} />}
          label={t.filesPage}
          count={files > 0 ? f.number(files) : undefined}
          active={route.page === "files"}
          onClick={() => navigate({ page: "files" })}
        />
        <NavRow
          icon={<Smartphone size={18} strokeWidth={2} />}
          label={t.fromPhone}
          count={held > 0 ? f.number(held) : undefined}
          countLabel={held > 0 ? t.programWaiting(held) : undefined}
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
