// Settings: how clicks and selecting work (ClicksSettings.tsx), the library's folders and how they are followed,
// receiving from a phone, what closing the window does, the thumbnails, the look, the language and the version.

import { Check, Ellipsis, Folder, FolderPlus, FolderTree, RefreshCw, X } from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import type {
  Accent,
  CacheInfo,
  LibraryFolderInfo,
  ReceiveStatus,
  StartupState,
  ThemeChoice,
  VideoCacheInfo,
} from "../api/types";
import { ConfirmDialog } from "../components/Dialog";
import { Popover } from "../components/Popover";
import { LANGUAGES, resolveLanguage, type Language } from "../i18n/format";
import { useI18n } from "../i18n/i18n";
import { errorText, useBackend, useLibrary, useNavigation, useSettings, useSystem, useToast } from "../state/app";
import { useReceive } from "../state/receive";
import { ClicksCard } from "./ClicksSettings";
import { ACCENTS, asAccent, asThemeChoice, isDarkTheme, paintedTheme, THEME_CHOICES, usePrefersDark } from "../theme/theme";
import "./settings.css";

/** A language's name in itself: English, Deutsch, Italiano. */
function nativeName(language: Language): string {
  try {
    const name = new Intl.DisplayNames([language], { type: "language" }).of(language) ?? language;
    return name.charAt(0).toLocaleUpperCase(language) + name.slice(1);
  } catch {
    return language;
  }
}

function Card({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <section className="settings-card">
      <h2>{title}</h2>
      {note && <p className="settings-note">{note}</p>}
      {children}
    </section>
  );
}

function Switch({ label, detail, checked, onChange }: { label: string; detail: string; checked: boolean; onChange(value: boolean): void }) {
  return (
    <div className="switch-row">
      <div className="switch-text">
        <span className="switch-label">{label}</span>
        <span className="switch-detail">{detail}</span>
      </div>
      <button type="button" role="switch" aria-checked={checked} aria-label={label} className="switch" onClick={() => onChange(!checked)} />
    </div>
  );
}

/** A library folder: its name and path, what it holds and how far it is read; its ⋯ opens it in Folders, reads it
 * again or removes it from the library. */
function FolderRow({ folder, onRemove }: { folder: LibraryFolderInfo; onRemove(folder: LibraryFolderInfo): void }) {
  const backend = useBackend();
  const { t } = useI18n();
  const { reloadFolders, tree } = useLibrary();
  const { navigate } = useNavigation();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const state =
    folder.state === "missing"
      ? t.folderMissing
      : folder.state === "indexing"
        ? t.folderIndexing(folder.progress)
        : t.upToDate;
  const name = folder.path.split(/[\\/]/).filter((part) => part !== "").pop() ?? folder.path;
  const root = tree.find((node) => node.libraryFolderId === folder.id && node.parentId === null);
  const act = (run: () => void) => {
    setOpen(false);
    run();
  };
  return (
    <div className="folder-row" data-state={folder.state}>
      <span className="folder-tile">
        <Folder size={18} strokeWidth={2} aria-hidden />
      </span>
      <div className="folder-text">
        <span className="folder-names">
          <span className="folder-name">{name}</span>
          <span className="folder-path selectable" title={folder.path}>
            {folder.path}
          </span>
        </span>
        <span className="folder-detail">
          {t.libraryFolderMeta(folder.itemCount, folder.fileCount, folder.folderCount)} · {state}
        </span>
        {folder.state === "indexing" && folder.progress !== null && (
          <span className="folder-progress" aria-hidden>
            <span style={{ width: `${Math.min(1, folder.progress) * 100}%` }} />
          </span>
        )}
      </div>
      <Popover
        open={open}
        onClose={() => setOpen(false)}
        label={t.moreFor(name)}
        trigger={
          <button
            type="button"
            className="icon-btn"
            aria-label={t.moreFor(name)}
            title={t.moreFor(name)}
            aria-haspopup="menu"
            aria-expanded={open}
            onClick={() => setOpen((value) => !value)}
          >
            <Ellipsis size={18} strokeWidth={2} aria-hidden />
          </button>
        }
      >
        <div role="menu" aria-label={name}>
          <button
            type="button"
            role="menuitem"
            className="menu-item"
            disabled={!root}
            onClick={() => act(() => navigate({ page: "folders", folder: root?.id ?? null }))}
          >
            <span className="menu-check">
              <FolderTree size={16} strokeWidth={2} aria-hidden />
            </span>
            <span className="menu-label">{t.openInFolders}</span>
          </button>
          <button
            type="button"
            role="menuitem"
            className="menu-item"
            onClick={() =>
              act(() =>
                backend
                  .rescanLibraryFolder(folder.id)
                  .then(reloadFolders, (error: unknown) => toast.show({ message: errorText(t, error), tone: "error" })),
              )
            }
          >
            <span className="menu-check">
              <RefreshCw size={16} strokeWidth={2} aria-hidden />
            </span>
            <span className="menu-label">{t.readItAgain}</span>
          </button>
          <div className="menu-divider" />
          <button type="button" role="menuitem" className="menu-item" onClick={() => act(() => onRemove(folder))}>
            <span className="menu-check">
              <X size={16} strokeWidth={2} aria-hidden />
            </span>
            <span className="menu-label">
              {t.remove}
              <span className="menu-detail">{t.filesStay}</span>
            </span>
          </button>
        </div>
      </Popover>
    </div>
  );
}

function ThemePreview({ theme, accent }: { theme: Exclude<ThemeChoice, "system">; accent: Accent }) {
  return (
    <span className="theme-preview" data-theme={theme} data-accent={accent} aria-hidden>
      <span className="theme-preview-sidebar">
        <span className="theme-preview-dot" />
        <span className="theme-preview-line" />
        <span className="theme-preview-line short" />
      </span>
      <span className="theme-preview-main">
        <span className="theme-preview-line wide" />
        <span className="theme-preview-grid">
          <span />
          <span />
          <span />
          <span />
          <span />
          <span />
        </span>
      </span>
    </span>
  );
}

/** Ask for a password: off by default; on, a field to set one, and to set a new one later. */
function PasswordSetting({ fail }: { fail(error: unknown): void }) {
  const backend = useBackend();
  const { t } = useI18n();
  const { status, set } = useReceive();
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState("");
  const [shown, setShown] = useState(false);
  const has = status?.password ?? false;
  const on = has || editing;

  const turn = (wanted: boolean) => {
    setValue("");
    setEditing(wanted);
    if (!wanted && has) {
      backend.setReceivePassword(null).then((changed) => {
        set(changed);
        toast.show({ message: t.passwordRemoved });
      }, fail);
    }
  };
  const save = (event: FormEvent) => {
    event.preventDefault();
    const password = value.trim();
    if (password === "") {
      return;
    }
    backend.setReceivePassword(password).then((changed) => {
      set(changed);
      setEditing(false);
      setValue("");
      setShown(false);
      toast.show({ message: t.passwordSaved });
    }, fail);
  };

  return (
    <>
      <Switch label={t.askPassword} detail={t.askPasswordDetail} checked={on} onChange={turn} />
      {on && (
        <form className="password-row" onSubmit={save}>
          <label className="field password-field">
            <span className="visually-hidden">{has ? t.newPassword : t.password}</span>
            <input
              type={shown ? "text" : "password"}
              value={value}
              placeholder={has ? t.newPassword : t.password}
              autoComplete="new-password"
              spellCheck={false}
              onChange={(event) => setValue(event.target.value)}
            />
          </label>
          <button type="button" className="btn btn-outline" onClick={() => setShown((current) => !current)}>
            {shown ? t.hidePassword : t.showPassword}
          </button>
          <button type="submit" className="btn btn-primary" disabled={value.trim() === ""}>
            {t.savePassword}
          </button>
        </form>
      )}
      {has && !editing && value === "" && <p className="settings-note password-note">{t.passwordSet}</p>}
    </>
  );
}

/** One of the folders what a phone sends goes into, with its way to open it and to choose another. */
function ReceiveFolderRow({
  label,
  path,
  onOpen,
  onChange,
}: {
  label: string;
  path: string;
  onOpen(): void;
  onChange(): void;
}) {
  const { t } = useI18n();
  return (
    <div className="folder-row" role="group" aria-label={label}>
      <span className="folder-tile">
        <Folder size={18} strokeWidth={2} aria-hidden />
      </span>
      <div className="folder-text">
        <span className="folder-detail">{label}</span>
        <span className="folder-path selectable">{path}</span>
      </div>
      <button type="button" className="btn btn-outline" onClick={onOpen}>
        {t.openTheFolder}
      </button>
      <button type="button" className="btn btn-outline" onClick={onChange}>
        {t.changeFolder}
      </button>
    </div>
  );
}

/** Where what a phone sends goes, and how receiving starts. */
function FromPhoneCard({ fail }: { fail(error: unknown): void }) {
  const backend = useBackend();
  const { t } = useI18n();
  const { settings, update } = useSettings();
  const { status, set } = useReceive();
  const folder = status?.folder || settings.receiveFolder;
  const filesFolder = status?.filesFolder || settings.receiveFilesFolder;
  const changed = (next: ReceiveStatus | null) => {
    if (next) {
      set(next);
    }
  };
  return (
    <Card title={t.fromPhone} note={t.receiveFolders}>
      <ReceiveFolderRow
        label={t.photosAndVideos}
        path={folder}
        onOpen={() => void backend.openReceiveFolder().catch(fail)}
        onChange={() => backend.pickReceiveFolder().then(changed, fail)}
      />
      <ReceiveFolderRow
        label={t.everythingElse}
        path={filesFolder}
        onOpen={() => void backend.openFilesFolder().catch(fail)}
        onChange={() => backend.pickReceiveFilesFolder().then(changed, fail)}
      />
      <div className="settings-divider" />
      <Switch
        label={t.receiveAtStart}
        detail={t.receiveAtStartDetail}
        checked={settings.receiveAtStart}
        onChange={(value) => update({ receiveAtStart: value })}
      />
      <PasswordSetting fail={fail} />
    </Card>
  );
}

export function SettingsPage() {
  const backend = useBackend();
  const { t, f } = useI18n();
  const system = useSystem();
  const { settings, update } = useSettings();
  const { folders, reloadFolders, reloadAlbums, itemsChanged } = useLibrary();
  const toast = useToast();
  const [cache, setCache] = useState<CacheInfo | null>(null);
  const [videos, setVideos] = useState<VideoCacheInfo | null>(null);
  const [startup, setStartup] = useState<StartupState | null>(null);
  const [removing, setRemoving] = useState<LibraryFolderInfo | null>(null);
  const fail = useCallback(
    (error: unknown) => toast.show({ message: errorText(t, error), tone: "error" }),
    [toast, t],
  );

  useEffect(() => {
    let current = true;
    // As Windows has it now: Startup apps may have switched it off since.
    backend.startupState().then(
      (state) => {
        if (current) {
          setStartup(state);
        }
      },
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [backend]);

  useEffect(() => {
    let current = true;
    backend.thumbnailCache().then(
      (info) => {
        if (current) {
          setCache(info);
        }
      },
      () => undefined,
    );
    backend.videoCache().then(
      (info) => {
        if (current) {
          setVideos(info);
        }
      },
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [backend]);

  const addFolder = () => {
    backend
      .pickFolder()
      .then((path) => (path ? backend.addLibraryFolders([path]) : null))
      .then((added) => {
        if (added) {
          reloadFolders();
          itemsChanged();
        }
      }, fail);
  };

  const accent = asAccent(settings.accent);
  const theme = asThemeChoice(settings.theme);
  const nightTheme = isDarkTheme(settings.nightTheme) ? settings.nightTheme : "graphite";
  const painted = paintedTheme(settings.theme, settings.nightTheme, usePrefersDark());
  const windowsLanguage = resolveLanguage("system", system.uiLanguages);
  const languageChoice = settings.language === "en" || settings.language === "de" || settings.language === "it" ? settings.language : "system";
  const platformName = system.platform === "macos" ? "macOS" : system.platform === "linux" ? "Linux" : "Windows";

  return (
    <section className="settings-page">
      <header className="page-header">
        <div className="page-title">
          <h1>{t.settings}</h1>
        </div>
      </header>
      <div className="settings-scroll">
        <div className="settings-wide">
          <ClicksCard />
        </div>
        <div className="settings-grid">
          <Card title={t.foldersTitle} note={t.libraryNote}>
            <div className="folder-list">
              {folders.length === 0 && <p className="settings-empty">{t.noLibraryFolders}</p>}
              {folders.map((folder) => (
                <FolderRow key={folder.id} folder={folder} onRemove={setRemoving} />
              ))}
            </div>
            <button type="button" className="btn btn-outline" onClick={addFolder}>
              <FolderPlus size={17} strokeWidth={2} aria-hidden />
              {t.addFolder}
            </button>
            <p className="settings-note">{t.phoneFoldersShown}</p>
            <div className="settings-divider" />
            <Switch
              label={t.folderAlbumsSetting}
              detail={t.folderAlbumsDetail}
              checked={settings.folderAlbums}
              onChange={(value) => {
                update({ folderAlbums: value });
                setTimeout(reloadAlbums, 50);
              }}
            />
            <Switch
              label={t.watchFolders}
              detail={t.watchFoldersDetail}
              checked={settings.watchFolders}
              onChange={(value) => update({ watchFolders: value })}
            />
            <Switch
              label={t.pauseOnBattery}
              detail={t.pauseOnBatteryDetail}
              checked={settings.pauseOnBattery}
              onChange={(value) => update({ pauseOnBattery: value })}
            />
          </Card>

          <FromPhoneCard fail={fail} />

          <Card title={t.windowCard} note={t.windowNote}>
            {startup?.available && (
              <Switch
                label={t.startWithWindows}
                detail={t.startWithWindowsDetail}
                checked={startup.enabled}
                onChange={(value) => void backend.setStartWithWindows(value).then(setStartup, fail)}
              />
            )}
            <Switch
              label={t.stayInTray}
              detail={t.stayInTrayDetail}
              checked={settings.stayInTray}
              onChange={(value) => update({ stayInTray: value })}
            />
          </Card>

          <Card title={t.thumbnails} note={t.thumbnailsNote}>
            <div className="cache-size">
              <span className="cache-bytes">{cache ? f.bytes(cache.bytes) : " "}</span>
              {cache && <span className="cache-count">{t.forItems(cache.thumbnails)}</span>}
            </div>
            {cache && <p className="cache-path selectable">{cache.path}</p>}
            <div className="settings-actions">
              <button type="button" className="btn btn-outline" onClick={() => void backend.openDataFolder().catch(fail)}>
                {t.openTheFolder}
              </button>
              <button
                type="button"
                className="btn btn-outline"
                onClick={() =>
                  backend.clearThumbnails().then(() => {
                    toast.show({ message: t.thumbnailsCleared });
                    void backend.thumbnailCache().then(setCache, () => undefined);
                  }, fail)
                }
              >
                {t.makeThemAgain}
              </button>
            </div>
          </Card>

          <Card title={t.convertedVideos} note={t.convertedVideosNote(f.bytes(videos?.limitBytes ?? 10 * 1024 ** 3))}>
            <div className="cache-size">
              <span className="cache-bytes">{videos ? f.bytes(videos.bytes) : " "}</span>
              {videos && <span className="cache-count">{t.forVideos(videos.videos)}</span>}
            </div>
            <div className="settings-actions">
              <button
                type="button"
                className="btn btn-outline"
                disabled={!videos || videos.videos === 0}
                onClick={() =>
                  backend.clearVideoCache().then(() => {
                    toast.show({ message: t.convertedDeleted });
                    void backend.videoCache().then(setVideos, () => undefined);
                  }, fail)
                }
              >
                {t.deleteThem}
              </button>
            </div>
          </Card>

          <Card title={t.appearance} note={t.appearanceNote}>
            <h3 className="settings-label">{t.theme}</h3>
            <div className="theme-grid" role="radiogroup" aria-label={t.theme}>
              {THEME_CHOICES.map((choice) => (
                <button
                  key={choice}
                  type="button"
                  role="radio"
                  aria-checked={theme === choice}
                  className="theme-tile"
                  onClick={() =>
                    update(isDarkTheme(choice) ? { theme: choice, nightTheme: choice } : { theme: choice })
                  }
                >
                  <span className="theme-frame">
                    {choice === "system" ? (
                      <span className="theme-split">
                        <ThemePreview theme="light" accent={accent} />
                        <ThemePreview theme={nightTheme} accent={accent} />
                      </span>
                    ) : (
                      <ThemePreview theme={choice} accent={accent} />
                    )}
                  </span>
                  <span className="theme-name">{t.themes[choice]}</span>
                </button>
              ))}
            </div>
            <h3 className="settings-label">{t.accent}</h3>
            <div className="accent-row" role="radiogroup" aria-label={t.accent}>
              {ACCENTS.map((value) => (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={accent === value}
                  aria-label={t.accents[value]}
                  title={t.accents[value]}
                  className="accent-swatch"
                  data-theme={painted}
                  data-accent={value}
                  onClick={() => update({ accent: value })}
                >
                  {accent === value && <Check size={16} strokeWidth={3} aria-hidden />}
                </button>
              ))}
            </div>
          </Card>

          <Card title={t.language} note={t.languageNote}>
            <div className="language-list" role="radiogroup" aria-label={t.language}>
              <button
                type="button"
                role="radio"
                aria-checked={languageChoice === "system"}
                className="language-row"
                onClick={() => update({ language: "system" })}
              >
                <span className="radio" aria-hidden />
                <span className="language-name">{t.sameAsWindows}</span>
                <span className="language-detail" lang={windowsLanguage}>
                  {nativeName(windowsLanguage)}
                </span>
              </button>
              {LANGUAGES.map((language) => {
                const native = nativeName(language);
                const translated = f.languageName(language);
                return (
                  <button
                    key={language}
                    type="button"
                    role="radio"
                    aria-checked={languageChoice === language}
                    className="language-row"
                    onClick={() => update({ language })}
                  >
                    <span className="radio" aria-hidden />
                    <span className="language-name" lang={language}>
                      {native}
                    </span>
                    {translated !== native && <span className="language-detail">{translated}</span>}
                  </button>
                );
              })}
            </div>
          </Card>

          <Card title={t.about}>
            <p className="about-version">{t.version(system.version)}</p>
            <p className="settings-note">{platformName}</p>
            <div className="settings-actions">
              <button type="button" className="btn btn-outline" onClick={() => void backend.openLicenses().catch(fail)}>
                {t.openSourceLicenses}
              </button>
            </div>
          </Card>
        </div>
      </div>
      {removing && (
        <ConfirmDialog
          title={t.removeFolderQuestion(removing.path)}
          detail={t.removeFolderDetail}
          confirmLabel={t.remove}
          onCancel={() => setRemoving(null)}
          onConfirm={() => {
            const folder = removing;
            setRemoving(null);
            backend.removeLibraryFolder(folder.id).then(() => {
              reloadFolders();
              reloadAlbums();
              itemsChanged();
            }, fail);
          }}
        />
      )}
    </section>
  );
}
