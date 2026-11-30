// The page of a search's results (docs/ui.md, Search): the chips of the search window, the albums and the files found
// above, and the photos and videos found as a timeline of their own, with its circles, its selection and its viewer.
// Its title opens the search window again, to change the search.

import { ArrowLeft, Search } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import type { SearchResults } from "../api/types";
import { Highlight } from "../components/Highlight";
import { FileKindIcon, typeLabel } from "../files/kinds";
import { useI18n } from "../i18n/i18n";
import { folderInWords } from "../receive/deliveries";
import { findRanges, queryWords } from "../search/albumSearch";
import { SEARCH_KINDS, showOf, toFilter, tokenLabel, type SearchKind, type SearchState } from "../search/query";
import { usePalette } from "../search/SearchPalette";
import { errorText, useBackend, useLibrary, useNavigation, useToast } from "../state/app";
import { AlbumCover } from "../timeline/AlbumPicker";
import { TimelineView } from "../timeline/TimelineView";
import "../search/search.css";

/** The files the page lists above the photos and videos before Show all. */
const FILES_ABOVE = 5;
/** The most files the page lists. */
const FILES_LISTED = 1000;

export function SearchPage({ search, open }: { search: SearchState; open: number | null }) {
  const backend = useBackend();
  const { t, f } = useI18n();
  const { navigate } = useNavigation();
  const { itemsVersion } = useLibrary();
  const toast = useToast();
  const openPalette = usePalette();
  const filter = useMemo(() => toFilter(search), [search]);
  const key = JSON.stringify(filter);
  const [results, setResults] = useState<{ key: string; version: number; found: SearchResults } | null>(null);
  useEffect(() => {
    let current = true;
    backend.search({ filter, show: "all", limit: 0, fileLimit: FILES_LISTED }).then(
      (found) => current && setResults({ key, version: itemsVersion, found }),
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [backend, filter, key, itemsVersion]);
  const found = results?.key === key ? results.found : null;
  const words = queryWords(search.text);
  const choose = (kind: SearchKind) => navigate({ page: "search", search: { ...search, kind } });
  const label = [search.text.trim(), ...search.tokens.map((token) => tokenLabel(token, f))].filter((part) => part !== "");
  const what = label.length > 0 ? `“${label.join(" · ")}”` : t.searchKinds[search.kind];
  const counts: Record<SearchKind, number> | null = found
    ? {
        all: found.albums.length + found.photos + found.videos + found.fileCount,
        albums: found.albums.length,
        photos: found.photos,
        videos: found.videos,
        files: found.fileCount,
      }
    : null;

  const title = () => (
    <>
      <button
        type="button"
        className="icon-btn page-back"
        aria-label={t.backToSearch}
        title={t.backToSearch}
        onClick={() => openPalette(search)}
      >
        <ArrowLeft size={20} strokeWidth={2} aria-hidden />
      </button>
      <h1>
        <button type="button" className="search-title" title={t.search} onClick={() => openPalette(search)}>
          <Search size={17} strokeWidth={2} aria-hidden />
          {what}
        </button>
      </h1>
      {counts && <span className="page-count">{t.resultCount(counts[search.kind])}</span>}
    </>
  );

  const chips = (
    <div className="search-chips" role="radiogroup" aria-label={t.searchResults}>
      {SEARCH_KINDS.map((kind) => (
        <button
          key={kind}
          type="button"
          role="radio"
          aria-checked={search.kind === kind}
          className="palette-chip"
          onClick={() => choose(kind)}
        >
          {t.searchKinds[kind]}
          {counts && <span className="palette-chip-count">{f.number(counts[kind])}</span>}
        </button>
      ))}
    </div>
  );

  const albums = found && found.albums.length > 0 && (
    <section className="search-strip">
      <h2>
        {t.albumsSection} · {f.number(found.albums.length)}
      </h2>
      <div className="search-albums">
        {found.albums.map((album) => (
          <button
            key={`${album.kind}-${album.id}`}
            type="button"
            className="search-album"
            onClick={() => navigate({ page: "album", album: { kind: album.kind, id: album.id } })}
          >
            <AlbumCover album={album} size="card" />
            <span className="search-album-name">
              <Highlight text={album.name} ranges={findRanges(album.name, words)} />
            </span>
            <span className="search-album-detail">
              {[album.parentPath, t.itemCount(album.itemCount)].filter((part) => part !== null).join(" · ")}
            </span>
          </button>
        ))}
      </div>
    </section>
  );

  const fileList = (limit: number | null) =>
    found &&
    found.files.length > 0 && (
      <section className="search-strip">
        <h2>
          {t.filesSection} · {f.number(found.fileCount)}
        </h2>
        <ul className="search-files">
          {(limit === null ? found.files : found.files.slice(0, limit)).map((file) => (
            <li key={file.id} className="search-file">
              <span className="palette-file-icon">
                <FileKindIcon name={file.name} kind={file.kind} size={18} />
              </span>
              <span className="palette-row-text">
                <span className="palette-row-name">
                  <Highlight text={file.name} ranges={findRanges(file.name, words)} />
                </span>
                <span className="palette-row-detail">
                  {t.fileFacts(typeLabel(t, file.name, file.kind), f.bytes(file.sizeBytes))} · {folderInWords(file.folder)}
                </span>
              </span>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() =>
                  void backend.openFile(file.id).catch((error: unknown) => toast.show({ message: errorText(t, error), tone: "error" }))
                }
              >
                {t.open}
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => navigate({ page: "folders", folder: file.folderId, select: { files: [file.id] } })}
              >
                {t.showInFolders}
              </button>
            </li>
          ))}
        </ul>
        {limit !== null && found.files.length > limit && (
          <button type="button" className="btn btn-link" onClick={() => choose("files")}>
            {t.showAllCount(found.fileCount)}
          </button>
        )}
      </section>
    );

  const nothing = (
    <div className="empty">
      <h2>{t.nothingFound(label.join(" · "))}</h2>
      <p>{t.nothingFoundDetail}</p>
    </div>
  );

  if (search.kind === "albums" || search.kind === "files") {
    const body = search.kind === "albums" ? albums : fileList(null);
    return (
      <section className="search-page timeline">
        <header className="page-header">
          <div className="page-title">{title()}</div>
        </header>
        <div className="search-above">{chips}</div>
        <div className="search-scroll">{found && (body || nothing)}</div>
      </section>
    );
  }

  return (
    <TimelineView
      album={null}
      viewKey={`search:${key}`}
      title={title}
      backLabel={t.searchResults}
      search={filter}
      show={showOf(search.kind)}
      openItem={open}
      above={
        <div className="search-above">
          {chips}
          {search.kind === "all" && albums}
          {search.kind === "all" && fileList(FILES_ABOVE)}
          {found && found.photos + found.videos > 0 && (
            <span className="search-section-title">
              {t.itemsSection} · {f.number(search.kind === "photos" ? found.photos : search.kind === "videos" ? found.videos : found.photos + found.videos)} ·{" "}
              {t.inAlbumsFound}
            </span>
          )}
        </div>
      }
      empty={found && counts?.all === 0 ? nothing : <p className="search-note">{t.resultsNote}</p>}
    />
  );
}
