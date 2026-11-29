// Albums: one's own and those from folders, grouped under their parent folder; the sidebar's search filters the page.

import { Check, ChevronDown, Ellipsis, Folder, Plus, Search } from "lucide-react";
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { AlbumSummary } from "../api/types";
import { ConfirmDialog, NameDialog } from "../components/Dialog";
import { Highlight } from "../components/Highlight";
import { Popover } from "../components/Popover";
import { useI18n } from "../i18n/i18n";
import { queryWords, searchAlbums, type Range } from "../search/albumSearch";
import {
  errorText,
  useBackend,
  useLibrary,
  useNavigation,
  useSettings,
  useToast,
  type AlbumsTab,
} from "../state/app";
import { AlbumCover } from "../timeline/AlbumPicker";
import "./albums.css";

type AlbumOrder = "newest" | "oldest" | "name";

const CARD_MIN = 196;
const CARD_GAP = 18;

function compareAlbums(order: AlbumOrder, collator: Intl.Collator) {
  return (a: AlbumSummary, b: AlbumSummary) => {
    if (order === "name") {
      return collator.compare(a.name, b.name);
    }
    const left = (order === "newest" ? a.lastDay : a.firstDay) ?? "";
    const right = (order === "newest" ? b.lastDay : b.firstDay) ?? "";
    const compared = order === "newest" ? right.localeCompare(left) : left.localeCompare(right);
    return compared || collator.compare(a.name, b.name);
  };
}

function AlbumCard({
  album,
  ranges,
  onRename,
  onDelete,
}: {
  album: AlbumSummary;
  ranges: readonly Range[];
  onRename(album: AlbumSummary): void;
  onDelete(album: AlbumSummary): void;
}) {
  const backend = useBackend();
  const { t, f } = useI18n();
  const { navigate } = useNavigation();
  const { reloadAlbums } = useLibrary();
  const toast = useToast();
  const [menu, setMenu] = useState(false);
  return (
    <div className="album-card" data-hidden={album.hidden || undefined}>
      <button
        type="button"
        className="album-card-open"
        onClick={() => navigate({ page: "album", album: { kind: album.kind, id: album.id } })}
      >
        <span className="album-card-cover">
          <AlbumCover album={album} size="card" />
          {album.kind === "folder" && (
            <span className="album-badge">
              <Folder size={12} strokeWidth={2.25} aria-hidden />
              {album.hidden ? t.hidden : t.folder}
            </span>
          )}
        </span>
        <span className="album-card-name">
          <Highlight text={album.name} ranges={ranges} />
        </span>
        <span className="album-card-meta">{t.albumMeta(album.itemCount, f.span(album.firstDay, album.lastDay))}</span>
      </button>
      <div className="album-card-more" data-open={menu || undefined}>
        <Popover
          open={menu}
          onClose={() => setMenu(false)}
          label={t.moreFor(album.name)}
          trigger={
            <button
              type="button"
              className="icon-btn icon-btn-sm"
              aria-label={t.moreFor(album.name)}
              title={t.moreFor(album.name)}
              aria-expanded={menu}
              onClick={() => setMenu((open) => !open)}
            >
              <Ellipsis size={16} strokeWidth={2} aria-hidden />
            </button>
          }
        >
          <div role="menu" aria-label={t.moreFor(album.name)}>
            {album.kind === "own" ? (
              <>
                <button
                  type="button"
                  role="menuitem"
                  className="menu-item"
                  onClick={() => {
                    setMenu(false);
                    onRename(album);
                  }}
                >
                  <span className="menu-label">{t.rename}</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="menu-item danger"
                  onClick={() => {
                    setMenu(false);
                    onDelete(album);
                  }}
                >
                  <span className="menu-label">{t.deleteAlbum}</span>
                </button>
              </>
            ) : (
              <button
                type="button"
                role="menuitem"
                className="menu-item"
                onClick={() => {
                  setMenu(false);
                  backend
                    .hideFolderAlbum(album.id, !album.hidden)
                    .then(reloadAlbums, (error: unknown) => toast.show({ message: errorText(t, error), tone: "error" }));
                }}
              >
                <span className="menu-label">{album.hidden ? t.showAlbumAgain : t.hideAlbum}</span>
              </button>
            )}
          </div>
        </Popover>
      </div>
    </div>
  );
}

function useColumns() {
  const element = useRef<HTMLDivElement>(null);
  const [columns, setColumns] = useState(5);
  useLayoutEffect(() => {
    const area = element.current;
    if (!area) {
      return undefined;
    }
    const measure = () => {
      const width = area.clientWidth;
      if (width > 0) {
        setColumns(Math.max(1, Math.floor((width + CARD_GAP) / (CARD_MIN + CARD_GAP))));
      }
    };
    measure();
    if (typeof ResizeObserver === "undefined") {
      return undefined;
    }
    const observer = new ResizeObserver(measure);
    observer.observe(area);
    return () => observer.disconnect();
  }, []);
  return { element, columns };
}

export function AlbumsPage({ tab, query, onQuery }: { tab: AlbumsTab; query: string; onQuery(query: string): void }) {
  const backend = useBackend();
  const { t, f, locale } = useI18n();
  const { albums, reloadAlbums } = useLibrary();
  const { settings } = useSettings();
  const { navigate } = useNavigation();
  const toast = useToast();
  const [order, setOrder] = useState<AlbumOrder>("newest");
  const [orderMenu, setOrderMenu] = useState(false);
  const [showHidden, setShowHidden] = useState(false);
  const [naming, setNaming] = useState(false);
  const [renaming, setRenaming] = useState<AlbumSummary | null>(null);
  const [deleting, setDeleting] = useState<AlbumSummary | null>(null);
  const { element, columns } = useColumns();
  const fail = (error: unknown) => toast.show({ message: errorText(t, error), tone: "error" });

  const searching = queryWords(query).length > 0;
  const collator = useMemo(() => new Intl.Collator(locale, { numeric: true, sensitivity: "base" }), [locale]);
  const dateWords = useCallback(
    (album: AlbumSummary) => (album.firstDay && album.lastDay ? f.monthWords(album.firstDay, album.lastDay) : ""),
    [f],
  );

  const folderAlbums = useMemo(() => (settings.folderAlbums ? albums.folders : []), [settings.folderAlbums, albums.folders]);
  const hiddenCount = folderAlbums.filter((album) => album.hidden).length;
  const visibleFolders = useMemo(
    () => folderAlbums.filter((album) => showHidden || !album.hidden),
    [folderAlbums, showHidden],
  );

  // Searching puts the albums matched by name first; without a search, they keep the order chosen.
  const ownMatches = useMemo(
    () => searchAlbums([...albums.own].sort(compareAlbums(order, collator)), query, dateWords),
    [albums.own, order, collator, query, dateWords],
  );
  const folderMatches = useMemo(
    () => searchAlbums([...visibleFolders].sort(compareAlbums(order, collator)), query, dateWords),
    [visibleFolders, order, collator, query, dateWords],
  );

  const groups = useMemo(() => {
    const byParent = new Map<string, typeof folderMatches>();
    for (const match of folderMatches) {
      const parent = match.album.parentPath ?? "";
      const list = byParent.get(parent) ?? [];
      list.push(match);
      byParent.set(parent, list);
    }
    return [...byParent.entries()];
  }, [folderMatches]);

  const total = ownMatches.length + (settings.folderAlbums ? folderMatches.length : 0);
  const ownAll = albums.own.length;
  const foldersAll = visibleFolders.length;
  const showOwn = tab !== "folders";
  const showFolders = tab !== "own" && settings.folderAlbums;
  const ownShown = tab === "all" && !searching ? ownMatches.slice(0, columns) : ownMatches;
  const orderLabels: Record<AlbumOrder, string> = {
    newest: t.albumSort.newest,
    oldest: t.albumSort.oldest,
    name: t.albumSort.name,
  };

  const shownCount = tab === "own" ? ownMatches.length : tab === "folders" ? folderMatches.length : total;
  const tabs: { value: AlbumsTab; label: string; count: number }[] = [
    { value: "all", label: t.allAlbums, count: total },
    { value: "own", label: t.myAlbums, count: ownMatches.length },
  ];
  if (settings.folderAlbums) {
    tabs.push({ value: "folders", label: t.fromFolders, count: folderMatches.length });
  }
  const nothingFound = searching && shownCount === 0;

  return (
    <section className="albums-page">
      <header className="page-header">
        <div className="page-title">
          <h1>{t.albums}</h1>
          <span className="page-count">{searching ? t.albumsMatch(shownCount, query.trim()) : t.albumCount(shownCount)}</span>
        </div>
        <div className="page-controls">
          <div className="segmented" role="group" aria-label={t.albums}>
            {tabs.map(({ value, label, count }) => (
              <button
                key={value}
                type="button"
                aria-pressed={tab === value}
                onClick={() => navigate({ page: "albums", tab: value })}
              >
                {label}
                <span className="segmented-count">{f.number(count)}</span>
              </button>
            ))}
          </div>
          <Popover
            open={orderMenu}
            onClose={() => setOrderMenu(false)}
            label={t.order}
            trigger={
              <button
                type="button"
                className="btn btn-ghost"
                aria-expanded={orderMenu}
                onClick={() => setOrderMenu((open) => !open)}
              >
                {orderLabels[order]}
                <ChevronDown size={16} strokeWidth={2} aria-hidden />
              </button>
            }
          >
            <div role="menu" aria-label={t.order}>
              {(["newest", "oldest", "name"] as const).map((value) => (
                <button
                  key={value}
                  type="button"
                  role="menuitemradio"
                  aria-checked={order === value}
                  className="menu-item"
                  onClick={() => {
                    setOrder(value);
                    setOrderMenu(false);
                  }}
                >
                  <span className="menu-check">{order === value && <Check size={16} strokeWidth={2.5} aria-hidden />}</span>
                  <span className="menu-label">{orderLabels[value]}</span>
                </button>
              ))}
            </div>
          </Popover>
          <button type="button" className="btn btn-primary" onClick={() => setNaming(true)}>
            <Plus size={17} strokeWidth={2.25} aria-hidden />
            {t.newAlbum}
          </button>
        </div>
      </header>

      <div className="albums-scroll">
        <div className="albums-content" ref={element}>
          {nothingFound ? (
            <div className="empty">
              <span className="empty-icon">
                <Search size={26} strokeWidth={1.75} aria-hidden />
              </span>
              <h2>{t.noAlbumMatches(query.trim())}</h2>
              <p>{t.searchHelp}</p>
              <button type="button" className="btn btn-outline" onClick={() => onQuery("")}>
                {t.clearSearch}
              </button>
            </div>
          ) : (
            <>
              {showOwn && (!searching || ownMatches.length > 0) && (
                <section className="albums-section">
                  <div className="albums-section-head">
                    <h2>{t.myAlbums}</h2>
                    {tab === "all" && !searching && ownAll > ownShown.length && (
                      <button
                        type="button"
                        className="btn btn-ghost albums-show-all"
                        onClick={() => navigate({ page: "albums", tab: "own" })}
                      >
                        {t.showAllAlbums(ownAll)}
                      </button>
                    )}
                  </div>
                  {ownMatches.length === 0 ? (
                    <div className="albums-none">
                      <h3>{t.noOwnAlbumsTitle}</h3>
                      <p>{t.noOwnAlbumsText}</p>
                    </div>
                  ) : (
                    <div className="album-grid">
                      {ownShown.map((match) => (
                        <AlbumCard
                          key={match.album.id}
                          album={match.album}
                          ranges={match.nameRanges}
                          onRename={setRenaming}
                          onDelete={setDeleting}
                        />
                      ))}
                    </div>
                  )}
                </section>
              )}

              {tab !== "own" && !settings.folderAlbums && (
                <section className="albums-section">
                  <div className="albums-section-head">
                    <h2>{t.fromFolders}</h2>
                  </div>
                  <p className="albums-note">{t.folderAlbumsOff}</p>
                </section>
              )}

              {showFolders && (!searching || folderMatches.length > 0) && (
                <section className="albums-section">
                  <div className="albums-section-head">
                    <h2>{t.fromFolders}</h2>
                  </div>
                  <p className="albums-note">{t.fromFoldersNote}</p>
                  {foldersAll === 0 && <p className="albums-note">{t.noFolderAlbums}</p>}
                  {groups.map(([parent, matches]) => (
                    <div className="albums-group" key={parent}>
                      <h3 className="albums-group-head">
                        <Folder size={15} strokeWidth={2} aria-hidden />
                        <span className="albums-group-path">{parent}</span>
                        <span className="albums-group-count">{t.albumCount(matches.length)}</span>
                      </h3>
                      <div className="album-grid">
                        {matches.map((match) => (
                          <AlbumCard
                            key={match.album.id}
                            album={match.album}
                            ranges={match.nameRanges}
                            onRename={setRenaming}
                            onDelete={setDeleting}
                          />
                        ))}
                      </div>
                    </div>
                  ))}
                  {hiddenCount > 0 && !searching && (
                    <button type="button" className="btn btn-ghost albums-hidden" onClick={() => setShowHidden((value) => !value)}>
                      {showHidden ? t.hideHidden : t.showHidden(hiddenCount)}
                    </button>
                  )}
                </section>
              )}
            </>
          )}
        </div>
      </div>

      {naming && (
        <NameDialog
          title={t.newAlbum}
          initial=""
          confirmLabel={t.create}
          onCancel={() => setNaming(false)}
          onSubmit={(name) => {
            setNaming(false);
            backend.createAlbum(name, []).then((album) => {
              reloadAlbums();
              navigate({ page: "album", album: { kind: "own", id: album.id } });
            }, fail);
          }}
        />
      )}
      {renaming && (
        <NameDialog
          title={t.renameAlbum}
          initial={renaming.name}
          confirmLabel={t.save}
          onCancel={() => setRenaming(null)}
          onSubmit={(name) => {
            const album = renaming;
            setRenaming(null);
            backend.renameAlbum(album.id, name).then(reloadAlbums, fail);
          }}
        />
      )}
      {deleting && (
        <ConfirmDialog
          title={t.deleteAlbumQuestion(deleting.name)}
          detail={t.deleteAlbumDetail}
          confirmLabel={t.deleteAlbum}
          danger
          onCancel={() => setDeleting(null)}
          onConfirm={() => {
            const album = deleting;
            setDeleting(null);
            backend.deleteAlbum(album.id).then(() => {
              toast.show({ message: t.albumDeleted(album.name) });
              reloadAlbums();
            }, fail);
          }}
        />
      )}
    </section>
  );
}
