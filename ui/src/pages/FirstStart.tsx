// The first start: the folders to show, each counted through all its subfolders, albums from folders and watching,
// and Start. Browsing starts at once while indexing runs.

import { Folder, FolderPlus, Globe, Image as ImageIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { FolderCount, SuggestedFolderKind } from "../api/types";
import { LANGUAGES, type Language } from "../i18n/format";
import { useI18n } from "../i18n/i18n";
import { errorText, useBackend, useLibrary, useSettings, useSystem, useToast } from "../state/app";
import "./first-start.css";

interface FolderChoice {
  path: string;
  name: string;
  kind: SuggestedFolderKind | null;
  checked: boolean;
  count: FolderCount | null;
}

const NATIVE_NAMES: Record<Language, string> = { en: "English", de: "Deutsch", it: "Italiano" };

/** The look of a timeline, drawn without anyone's photos: rows of tiles in the theme's own tones. */
function Mosaic() {
  const rows = [
    [1.5, 0.75, 1.33, 1],
    [1.78, 1.5, 0.67],
    [1, 1.33, 1.5, 0.75],
    [1.5, 1.78, 1],
  ];
  return (
    <div className="mosaic" aria-hidden>
      {rows.map((row, rowIndex) => (
        <div className="mosaic-row" key={rowIndex}>
          {row.map((aspect, index) => (
            <span
              key={index}
              className="mosaic-tile"
              data-tone={(rowIndex * 3 + index) % 5}
              style={{ flexGrow: aspect, aspectRatio: String(aspect) }}
            />
          ))}
        </div>
      ))}
    </div>
  );
}

export function FirstStart() {
  const backend = useBackend();
  const system = useSystem();
  const { t, language } = useI18n();
  const { settings, update } = useSettings();
  const { reloadFolders, reloadAlbums, itemsChanged } = useLibrary();
  const toast = useToast();
  const [choices, setChoices] = useState<FolderChoice[]>(() =>
    system.suggestedFolders.map((folder) => ({
      path: folder.path,
      name: folder.displayName,
      kind: folder.kind,
      checked: true,
      count: null,
    })),
  );
  const [folderAlbums, setFolderAlbums] = useState(settings.folderAlbums);
  const [watch, setWatch] = useState(settings.watchFolders);
  const [starting, setStarting] = useState(false);
  const requested = useRef(new Set<string>());

  useEffect(() => {
    for (const choice of choices) {
      if (choice.count === null && !requested.current.has(choice.path)) {
        requested.current.add(choice.path);
        backend.countFolder(choice.path).then(
          (count) =>
            setChoices((current) => current.map((item) => (item.path === choice.path ? { ...item, count } : item))),
          () => undefined,
        );
      }
    }
  }, [choices, backend]);

  const chooseAnother = () => {
    backend.pickFolder().then((path) => {
      if (!path) {
        return;
      }
      setChoices((current) => {
        if (current.some((choice) => choice.path.toLowerCase() === path.toLowerCase())) {
          return current.map((choice) => (choice.path.toLowerCase() === path.toLowerCase() ? { ...choice, checked: true } : choice));
        }
        const name = path.slice(path.lastIndexOf("\\") + 1) || path;
        return [...current, { path, name, kind: null, checked: true, count: null }];
      });
    }, (error: unknown) => toast.show({ message: errorText(t, error), tone: "error" }));
  };

  const checked = choices.filter((choice) => choice.checked);
  const files = checked.reduce((sum, choice) => sum + (choice.count?.files ?? 0), 0);

  const start = () => {
    if (checked.length === 0 || starting) {
      return;
    }
    setStarting(true);
    backend.addLibraryFolders(checked.map((choice) => choice.path)).then(
      () => {
        update({ folderAlbums, watchFolders: watch, firstRunDone: true });
        reloadFolders();
        reloadAlbums();
        itemsChanged();
      },
      (error: unknown) => {
        setStarting(false);
        toast.show({ message: errorText(t, error), tone: "error" });
      },
    );
  };

  return (
    <div className="first-start">
      <div className="first-start-column">
        <div className="first-start-top">
          <span className="first-start-icon">
            <ImageIcon size={26} strokeWidth={2.25} aria-hidden />
          </span>
          <div className="segmented" role="group" aria-label={t.language}>
            <Globe size={15} strokeWidth={2} className="segmented-icon" aria-hidden />
            {LANGUAGES.map((code) => (
              <button
                key={code}
                type="button"
                lang={code}
                aria-pressed={language === code}
                onClick={() => update({ language: code })}
              >
                {NATIVE_NAMES[code]}
              </button>
            ))}
          </div>
        </div>
        <h1>{t.welcome}</h1>
        <p className="first-start-intro">{t.welcomeIntro}</p>

        <div className="first-start-card">
          {choices.map((choice) => (
            <label className="start-folder" key={choice.path}>
              <input
                type="checkbox"
                checked={choice.checked}
                onChange={(event) => {
                  const value = event.target.checked;
                  setChoices((current) =>
                    current.map((item) => (item.path === choice.path ? { ...item, checked: value } : item)),
                  );
                }}
              />
              <span className="folder-tile">
                <Folder size={18} strokeWidth={2} aria-hidden />
              </span>
              <span className="start-folder-text">
                <span className="start-folder-name">{choice.name}</span>
                <span className="start-folder-path">{choice.path}</span>
                {choice.kind === "oneDrivePictures" && <span className="start-folder-note">{t.oneDriveNote}</span>}
              </span>
              <span className="start-folder-count">
                {choice.count ? (
                  <>
                    <span className="start-folder-files">{t.files(choice.count.files)}</span>
                    <span className="start-folder-folders">{t.inFolders(choice.count.folders)}</span>
                  </>
                ) : (
                  <span className="start-folder-folders">{t.counting}</span>
                )}
              </span>
            </label>
          ))}
          <button type="button" className="start-folder start-folder-add" onClick={chooseAnother}>
            <span className="folder-tile">
              <FolderPlus size={18} strokeWidth={2} aria-hidden />
            </span>
            <span className="start-folder-name">{t.chooseAnotherFolder}</span>
          </button>
        </div>

        <div className="first-start-options">
          <label className="start-option">
            <input type="checkbox" checked={folderAlbums} onChange={(event) => setFolderAlbums(event.target.checked)} />
            <span className="start-option-label">
              {t.makeFolderAlbums}
              <small className="start-option-detail">{t.makeFolderAlbumsDetail}</small>
            </span>
          </label>
          <label className="start-option">
            <input type="checkbox" checked={watch} onChange={(event) => setWatch(event.target.checked)} />
            <span className="start-option-label">
              {t.watchTheseFolders}
              <small className="start-option-detail">{t.watchTheseFoldersDetail}</small>
            </span>
          </label>
        </div>

        <div className="first-start-actions">
          <button type="button" className="btn btn-primary btn-lg" disabled={checked.length === 0 || starting} onClick={start}>
            {t.start}
          </button>
          <span className="first-start-summary">
            {checked.length === 0 ? t.chooseAtLeastOne : t.startSummary(checked.length, files)}
          </span>
        </div>
        <p className="first-start-note">{t.dataNote(system.dataDir)}</p>
      </div>
      <Mosaic />
    </div>
  );
}
