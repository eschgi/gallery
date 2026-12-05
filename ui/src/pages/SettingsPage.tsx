// Settings, in tabs across the top: General (the language, the window, the version), Library (the library's folders
// and how they are read), Clicks and selection (ClicksSettings.tsx), From phone (where it arrives, and receiving),
// Appearance (the theme and the accent) and Storage (the thumbnails and the converted videos). It shows the tab it was
// left on, while Shoebox runs.

import {
  Check,
  Ellipsis,
  Folder,
  FolderPlus,
  FolderTree,
  HardDrive,
  MousePointerClick,
  Palette,
  RefreshCw,
  Settings2,
  Smartphone,
  X,
  type LucideIcon,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useState,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from "react";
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
import {
  errorText,
  SETTINGS_TABS,
  useBackend,
  useLibrary,
  useNavigation,
  useSettings,
  useSystem,
  useToast,
  type SettingsTab,
} from "../state/app";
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

/** Two columns of cards where the window is wide enough, one below the other where it is not. */
function Columns({ left, right }: { left: ReactNode; right: ReactNode }) {
  return (
    <div className="settings-columns">
      <div className="settings-column">{left}</div>
      <div className="settings-column">{right}</div>
    </div>
  );
}

/** Says what failed, in a toast. */
function useFail(): (error: unknown) => void {
  const { t } = useI18n();
  const toast = useToast();
  return useCallback((error: unknown) => toast.show({ message: errorText(t, error), tone: "error" }), [toast, t]);
}

/** General: the language, the window, and the version. */
function GeneralTab() {
  const backend = useBackend();
  const { t, f } = useI18n();
  const system = useSystem();
  const { settings, update } = useSettings();
  const fail = useFail();
  const [startup, setStartup] = useState<StartupState | null>(null);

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

  const windowsLanguage = resolveLanguage("system", system.uiLanguages);
  const languageChoice = settings.language === "en" || settings.language === "de" || settings.language === "it" ? settings.language : "system";
  const platformName = system.platform === "macos" ? "macOS" : system.platform === "linux" ? "Linux" : "Windows";

  return (
    <Columns
      left={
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
      }
      right={
        <>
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
          <Card title={t.about}>
            <p className="about-version">{t.version(system.version)}</p>
            <p className="settings-note">{platformName}</p>
            <div className="settings-actions">
              <button type="button" className="btn btn-outline" onClick={() => void backend.openLicenses().catch(fail)}>
                {t.openSourceLicenses}
              </button>
            </div>
          </Card>
        </>
      }
    />
  );
}

/** Library: the library folders, and how they are read. */
function LibraryTab() {
  const backend = useBackend();
  const { t } = useI18n();
  const { settings, update } = useSettings();
  const { folders, reloadFolders, reloadAlbums, itemsChanged } = useLibrary();
  const fail = useFail();
  const [removing, setRemoving] = useState<LibraryFolderInfo | null>(null);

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

  return (
    <>
      <Columns
        left={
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
          </Card>
        }
        right={
          <Card title={t.readingTitle} note={t.readingNote}>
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
        }
      />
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
    </>
  );
}

/** From phone: where what a phone sends arrives, and how receiving starts. */
function FromPhoneTab() {
  const backend = useBackend();
  const { t } = useI18n();
  const { settings, update } = useSettings();
  const { status, set } = useReceive();
  const { navigate } = useNavigation();
  const fail = useFail();
  const folder = status?.folder || settings.receiveFolder;
  const filesFolder = status?.filesFolder || settings.receiveFilesFolder;
  const changed = (next: ReceiveStatus | null) => {
    if (next) {
      set(next);
    }
  };
  return (
    <Columns
      left={
        <Card title={t.arrivesTitle} note={t.receiveFolders}>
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
        </Card>
      }
      right={
        <Card title={t.receivingTitle} note={t.receivingNote}>
          <Switch
            label={t.receiveAtStart}
            detail={t.receiveAtStartDetail}
            checked={settings.receiveAtStart}
            onChange={(value) => update({ receiveAtStart: value })}
          />
          <PasswordSetting fail={fail} />
          <button type="button" className="settings-link" onClick={() => navigate({ page: "receive" })}>
            {t.openFromPhonePage}
          </button>
        </Card>
      }
    />
  );
}

/** Appearance: the theme, and the accent. */
function AppearanceTab() {
  const { t } = useI18n();
  const { settings, update } = useSettings();
  const accent = asAccent(settings.accent);
  const theme = asThemeChoice(settings.theme);
  const nightTheme = isDarkTheme(settings.nightTheme) ? settings.nightTheme : "graphite";
  const painted = paintedTheme(settings.theme, settings.nightTheme, usePrefersDark());
  return (
    <Columns
      left={
        <Card title={t.theme} note={t.themeNote}>
          <div className="theme-grid" role="radiogroup" aria-label={t.theme}>
            {THEME_CHOICES.map((choice) => (
              <button
                key={choice}
                type="button"
                role="radio"
                aria-checked={theme === choice}
                className="theme-tile"
                onClick={() => update(isDarkTheme(choice) ? { theme: choice, nightTheme: choice } : { theme: choice })}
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
        </Card>
      }
      right={
        <Card title={t.accent} note={t.accentNote}>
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
      }
    />
  );
}

/** Storage: what Shoebox keeps in its data folder, the thumbnails and the converted videos. */
function StorageTab() {
  const backend = useBackend();
  const { t, f } = useI18n();
  const toast = useToast();
  const fail = useFail();
  const [cache, setCache] = useState<CacheInfo | null>(null);
  const [videos, setVideos] = useState<VideoCacheInfo | null>(null);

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

  return (
    <Columns
      left={
        <Card title={t.thumbnails} note={t.thumbnailsNote}>
          <div className="cache-size">
            <span className="cache-bytes">{cache ? f.bytes(cache.bytes) : " "}</span>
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
      }
      right={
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
      }
    />
  );
}

const TAB_ICONS: Record<SettingsTab, LucideIcon> = {
  general: Settings2,
  library: Folder,
  clicks: MousePointerClick,
  phone: Smartphone,
  appearance: Palette,
  storage: HardDrive,
};

/** The tabs, as Windows' own tab bars go: a click or Left and Right choose one, Home and End the first and the last. */
function SettingsTabs({ tab, onPick }: { tab: SettingsTab; onPick(tab: SettingsTab): void }) {
  const { t } = useI18n();
  const onKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    const at = SETTINGS_TABS.indexOf(tab);
    const last = SETTINGS_TABS.length - 1;
    const next =
      event.key === "ArrowRight"
        ? (at + 1) % SETTINGS_TABS.length
        : event.key === "ArrowLeft"
          ? (at + last) % SETTINGS_TABS.length
          : event.key === "Home"
            ? 0
            : event.key === "End"
              ? last
              : null;
    if (next === null) {
      return;
    }
    event.preventDefault();
    const picked = SETTINGS_TABS[next]!;
    onPick(picked);
    event.currentTarget.parentElement?.querySelector<HTMLElement>(`#settings-tab-${picked}`)?.focus();
  };
  return (
    <div className="settings-tabs" role="tablist" aria-label={t.settings}>
      {SETTINGS_TABS.map((id) => {
        const Icon = TAB_ICONS[id];
        const selected = id === tab;
        return (
          <button
            key={id}
            type="button"
            role="tab"
            id={`settings-tab-${id}`}
            className="settings-tab"
            aria-selected={selected}
            aria-controls="settings-panel"
            tabIndex={selected ? 0 : -1}
            onClick={() => onPick(id)}
            onKeyDown={onKeyDown}
          >
            <Icon size={16} strokeWidth={2} aria-hidden />
            <span>{t.settingsTabs[id]}</span>
          </button>
        );
      })}
    </div>
  );
}

export function SettingsPage() {
  const { t } = useI18n();
  const { settingsTab: tab, setSettingsTab } = useNavigation();
  return (
    <section className="settings-page">
      <header className="page-header settings-header">
        <div className="page-title">
          <h1>{t.settings}</h1>
        </div>
      </header>
      <SettingsTabs tab={tab} onPick={setSettingsTab} />
      <div className="settings-scroll" id="settings-panel" role="tabpanel" aria-labelledby={`settings-tab-${tab}`}>
        {tab === "general" && <GeneralTab />}
        {tab === "library" && <LibraryTab />}
        {tab === "clicks" && (
          <div className="settings-wide">
            <ClicksCard />
          </div>
        )}
        {tab === "phone" && <FromPhoneTab />}
        {tab === "appearance" && <AppearanceTab />}
        {tab === "storage" && <StorageTab />}
      </div>
    </section>
  );
}
