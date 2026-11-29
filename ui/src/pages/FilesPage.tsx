// The page Files (docs/ui.md): the files folder, where every file a phone sends that is no photo or video goes
// (`Downloads\From phone`), as tiles grouped by the day each came. A tile shows the file's first page where Windows can
// make one, else its kind; a click selects it, a day's circle the whole day, a double-click opens it in its own
// program. A program a phone sent waits above, until it is kept or deleted.

import { Check, Copy, ExternalLink, FolderInput, FolderOpen, Minus, Search, Trash, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { FileEntry, FileList } from "../api/types";
import { ConfirmDialog } from "../components/Dialog";
import { FileKindIcon, splitName, typeLabel } from "../files/kinds";
import { useI18n } from "../i18n/i18n";
import { folderInWords, HeldCard } from "../receive/HeldCard";
import { errorText, useBackend, useLibrary, useNavigation, useThrottled, useToast } from "../state/app";
import { useReceive } from "../state/receive";
import { useCompactActions } from "../timeline/TimelineView";
import "./files.css";

function FileTile({
  file,
  selected,
  selecting,
  onSelect,
  onOpen,
}: {
  file: FileEntry;
  selected: boolean;
  selecting: boolean;
  onSelect(range: boolean): void;
  onOpen(): void;
}) {
  const backend = useBackend();
  const { t, f } = useI18n();
  const url = backend.fileThumbnailUrl(file.name, file.stamp, "grid");
  const [failed, setFailed] = useState(false);
  const { stem, extension } = splitName(file.name);
  return (
    <li className="file-tile" data-selected={selected || undefined} data-selecting={selecting || undefined}>
      <button
        type="button"
        className="file-tile-open"
        title={file.name}
        aria-pressed={selected}
        onClick={(event) => onSelect(event.shiftKey)}
        onDoubleClick={onOpen}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            onOpen();
          }
        }}
      >
        <span className="file-tile-preview">
          {url && !failed ? (
            <img src={url} alt="" loading="lazy" onError={() => setFailed(true)} />
          ) : (
            <span className="file-tile-icon" data-kind={file.kind}>
              <FileKindIcon name={file.name} kind={file.kind} size={34} />
            </span>
          )}
        </span>
        <span className="file-tile-name">
          <span className="file-tile-stem">{stem}</span>
          <span className="file-tile-extension">{extension}</span>
        </span>
        <span className="file-tile-meta">{t.fileFacts(typeLabel(t, file.name, file.kind), f.bytes(file.sizeBytes))}</span>
      </button>
      <span className="file-tile-check" aria-hidden>
        <Check size={14} strokeWidth={3} />
      </span>
    </li>
  );
}

function DayCircle({
  names,
  selection,
  selectLabel,
  deselectLabel,
  onToggle,
}: {
  names: readonly string[];
  selection: ReadonlySet<string>;
  selectLabel: string;
  deselectLabel: string;
  onToggle(): void;
}) {
  const chosen = names.filter((name) => selection.has(name)).length;
  const state = chosen === 0 ? "none" : chosen === names.length ? "all" : "some";
  return (
    <button
      type="button"
      className="daycheck"
      data-state={state}
      aria-pressed={state === "all" ? true : state === "some" ? "mixed" : false}
      aria-label={state === "all" ? deselectLabel : selectLabel}
      onClick={onToggle}
    >
      <span className="daycheck-ring">
        {state === "all" && <Check size={14} strokeWidth={3} aria-hidden />}
        {state === "some" && <Minus size={14} strokeWidth={3} aria-hidden />}
      </span>
    </button>
  );
}

export function FilesPage({ select }: { select?: readonly string[] }) {
  const backend = useBackend();
  const { t, f } = useI18n();
  const toast = useToast();
  const { status } = useReceive();
  const { albums } = useLibrary();
  const { navigate } = useNavigation();
  const [list, setList] = useState<FileList | null>(null);
  const [query, setQuery] = useState("");
  const [selection, setSelection] = useState<ReadonlySet<string>>(() => new Set(select ?? []));
  const [recycling, setRecycling] = useState<string[] | null>(null);
  const lastClicked = useRef<string | null>(null);
  const scrolled = useRef(false);
  const request = useRef(0);
  const fail = useCallback((error: unknown) => toast.show({ message: errorText(t, error), tone: "error" }), [toast, t]);

  const load = useCallback(() => {
    const current = ++request.current;
    backend.files().then((files) => {
      if (current === request.current) {
        setList(files);
      }
    }, fail);
  }, [backend, fail]);
  const reload = useThrottled(load, 600);
  useEffect(() => {
    load();
    const focus = () => load();
    window.addEventListener("focus", focus);
    return () => window.removeEventListener("focus", focus);
  }, [load]);
  // What arrives, is kept or deleted changes the folder.
  const received = status?.received.map((file) => `${file.id}:${file.place}:${file.name}`).join("|") ?? "";
  const firstReceived = useRef(received);
  useEffect(() => {
    if (received !== firstReceived.current) {
      firstReceived.current = received;
      reload();
    }
  }, [received, reload]);

  // What the page was opened with is in sight once it is there.
  useEffect(() => {
    if (!list || scrolled.current || !select?.length) {
      return;
    }
    scrolled.current = true;
    const first = document.querySelector(".file-tile[data-selected]");
    first?.scrollIntoView?.({ block: "center" });
  }, [list, select]);

  const files = useMemo(() => list?.files ?? [], [list]);
  const words = query.trim().toLocaleLowerCase();
  const shown = useMemo(
    () => (words ? files.filter((file) => file.name.toLocaleLowerCase().includes(words)) : files),
    [files, words],
  );
  const days = useMemo(() => {
    const groups: { day: string; files: FileEntry[] }[] = [];
    for (const file of shown) {
      const last = groups.at(-1);
      if (last && last.day === file.addedDay) {
        last.files.push(file);
      } else {
        groups.push({ day: file.addedDay, files: [file] });
      }
    }
    return groups;
  }, [shown]);
  const order = useMemo(() => shown.map((file) => file.name), [shown]);
  // What is no longer there leaves the selection.
  const present = useMemo(() => new Set(files.map((file) => file.name)), [files]);
  const selected = useMemo(() => [...selection].filter((name) => present.has(name)), [selection, present]);
  const held = (status?.received ?? []).filter((file) => file.place === "held");

  const clear = () => {
    setSelection(new Set());
    lastClicked.current = null;
  };
  const toggle = (name: string, range: boolean) => {
    setSelection((current) => {
      const next = new Set(current);
      const from = lastClicked.current;
      if (range && from !== null && order.includes(from)) {
        const [start, end] = [order.indexOf(from), order.indexOf(name)].sort((a, b) => a - b) as [number, number];
        for (const each of order.slice(start, end + 1)) {
          next.add(each);
        }
      } else if (next.has(name)) {
        next.delete(name);
      } else {
        next.add(name);
      }
      return next;
    });
    lastClicked.current = name;
  };
  const toggleDay = (names: readonly string[]) => {
    setSelection((current) => {
      const next = new Set(current);
      const all = names.every((name) => next.has(name));
      for (const name of names) {
        if (all) {
          next.delete(name);
        } else {
          next.add(name);
        }
      }
      return next;
    });
  };
  const open = (name: string) => void backend.openFile(name).catch(fail);
  const report = (done: string, failed: number) =>
    toast.show({ message: failed > 0 ? `${done} · ${t.filesFailed(failed)}` : done, tone: failed > 0 ? "error" : undefined });
  const copy = () =>
    backend.copyFilesTo(selected).then((result) => {
      if (result) {
        report(t.filesCopied(result.done, result.destination ?? ""), result.failed);
        clear();
      }
    }, fail);
  const move = () =>
    backend.moveFilesTo(selected).then((result) => {
      if (result) {
        report(t.filesMoved(result.done, result.destination ?? ""), result.failed);
        clear();
        load();
      }
    }, fail);
  const recycle = (names: string[]) =>
    backend.recycleFiles(names).then((result) => {
      report(t.filesRecycled(result.done), result.failed);
      clear();
      load();
    }, fail);

  const [headerBar, setHeaderBar] = useState<HTMLElement | null>(null);
  useCompactActions(headerBar);
  const folder = list?.folder || status?.filesFolder || "";
  // The album of the upload folder, which holds what a phone sent of photos and videos.
  const uploadAlbum = albums.folders.find((album) => album.path === status?.folder);
  const albumName = uploadAlbum?.name ?? folderInWords(status?.folder ?? "").split(" › ").at(-1) ?? "";

  const header =
    selected.length > 0 ? (
      <header ref={setHeaderBar} className="page-header page-header-selecting">
        <button type="button" className="icon-btn" aria-label={t.clearSelection} title={t.clearSelection} onClick={clear}>
          <X size={20} strokeWidth={2} aria-hidden />
        </button>
        <div className="selection-title">
          <span className="selection-count">{t.selected(selected.length)}</span>
        </div>
        <div className="page-controls">
          <button type="button" className="btn btn-primary" onClick={() => selected.forEach(open)}>
            {t.open}
          </button>
          <button type="button" className="btn btn-ghost btn-collapsible" title={t.copyTo} onClick={() => void copy()}>
            <Copy size={18} strokeWidth={2} aria-hidden />
            <span className="btn-label">{t.copyTo}</span>
          </button>
          <button type="button" className="btn btn-ghost btn-collapsible" title={t.moveTo} onClick={() => void move()}>
            <FolderInput size={18} strokeWidth={2} aria-hidden />
            <span className="btn-label">{t.moveTo}</span>
          </button>
          {selected.length === 1 && (
            <button
              type="button"
              className="btn btn-ghost btn-collapsible"
              title={t.showInExplorer}
              onClick={() => void backend.revealFile(selected[0]!).catch(fail)}
            >
              <ExternalLink size={18} strokeWidth={2} aria-hidden />
              <span className="btn-label">{t.showInExplorer}</span>
            </button>
          )}
          <button
            type="button"
            className="icon-btn"
            aria-label={t.moveToRecycleBin}
            title={t.moveToRecycleBin}
            onClick={() => setRecycling(selected)}
          >
            <Trash size={19} strokeWidth={2} aria-hidden />
          </button>
        </div>
      </header>
    ) : (
      <header ref={setHeaderBar} className="page-header">
        <div className="page-title">
          <h1>{t.filesPage}</h1>
          {list && (
            <span className="page-count">
              {t.fileCount(files.length)}
              {folder && ` · ${folderInWords(folder)}`}
            </span>
          )}
        </div>
        <div className="page-controls">
          <label className="files-search">
            <Search size={16} strokeWidth={2} aria-hidden />
            <input
              type="search"
              value={query}
              placeholder={t.searchFiles}
              aria-label={t.searchFiles}
              onChange={(event) => setQuery(event.target.value)}
            />
          </label>
          <button
            type="button"
            className="btn btn-outline btn-collapsible"
            title={t.openTheFolder}
            onClick={() => void backend.openFilesFolder().catch(fail)}
          >
            <FolderOpen size={17} strokeWidth={2} aria-hidden />
            <span className="btn-label">{t.openTheFolder}</span>
          </button>
        </div>
      </header>
    );

  return (
    <section className="files-page">
      {header}
      <div className="files-scroll">
        <p className="files-note">
          <span>{t.photosNotHere(albumName)}</span>
          <button
            type="button"
            className="btn btn-link"
            onClick={() =>
              navigate(uploadAlbum ? { page: "album", album: { kind: "folder", id: uploadAlbum.id } } : { page: "timeline" })
            }
          >
            {t.showThem}
          </button>
        </p>
        {held.map((file) => (
          <HeldCard key={file.id} file={file} />
        ))}
        {list && files.length === 0 && (
          <div className="empty">
            <h2>{t.noFilesYet}</h2>
            <p>{t.noFilesDetail}</p>
          </div>
        )}
        {list && files.length > 0 && shown.length === 0 && (
          <div className="empty">
            <h2>{t.noFileMatches(query.trim())}</h2>
            <button type="button" className="btn btn-outline" onClick={() => setQuery("")}>
              {t.clearSearch}
            </button>
          </div>
        )}
        {days.map((day) => {
          const names = day.files.map((file) => file.name);
          const heading = f.dayHeading(day.day);
          return (
            <section key={day.day} className="files-day" aria-label={heading}>
              <div className="files-day-head">
                <DayCircle
                  names={names}
                  selection={selection}
                  selectLabel={t.selectDayFiles(names.length, heading)}
                  deselectLabel={t.deselectDayFiles(names.length, heading)}
                  onToggle={() => toggleDay(names)}
                />
                <h2>{heading}</h2>
                <span className="day-count">· {t.fileCount(names.length)}</span>
              </div>
              <ul className="files-grid">
                {day.files.map((file) => (
                  <FileTile
                    key={file.name}
                    file={file}
                    selected={selection.has(file.name)}
                    selecting={selected.length > 0}
                    onSelect={(range) => toggle(file.name, range)}
                    onOpen={() => open(file.name)}
                  />
                ))}
              </ul>
            </section>
          );
        })}
        {shown.length > 0 && <p className="files-footer">{t.filesNote}</p>}
      </div>
      {recycling && (
        <ConfirmDialog
          title={t.recycleFilesQuestion(recycling.length)}
          detail={t.recycleDetail(recycling.length)}
          confirmLabel={t.moveToRecycleBin}
          danger
          onConfirm={() => {
            const names = recycling;
            setRecycling(null);
            void recycle(names);
          }}
          onCancel={() => setRecycling(null)}
        />
      )}
    </section>
  );
}
