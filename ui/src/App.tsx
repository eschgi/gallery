// Gallery's UI: loads the system's facts and the settings, then shows the first start or the library. The window
// starts hidden and is shown once the first screen has drawn.

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import type { Backend } from "./api/backend";
import type { Settings, SystemInfo } from "./api/types";
import { Sidebar } from "./components/Sidebar";
import { ToastHost } from "./components/ToastHost";
import { resolveLanguage } from "./i18n/format";
import { createI18n, I18nProvider, useI18n } from "./i18n/i18n";
import { AlbumPage } from "./pages/AlbumPage";
import { AlbumsPage } from "./pages/AlbumsPage";
import { FirstStart } from "./pages/FirstStart";
import { SettingsPage } from "./pages/SettingsPage";
import { TimelinePage } from "./pages/TimelinePage";
import {
  BackendProvider,
  errorText,
  IndexStatusProvider,
  LibraryProvider,
  NavigationProvider,
  SettingsProvider,
  SystemProvider,
  ToastProvider,
  useBackend,
  useNavigation,
  useSettings,
  useSystem,
  useToast,
  type Route,
} from "./state/app";
import { useApplyTheme } from "./theme/theme";
import "./styles/app.css";

function useShowWindow(backend: Backend) {
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      void backend.showWindow().catch(() => undefined);
    });
    return () => cancelAnimationFrame(frame);
  }, [backend]);
}

/** The theme on the page and the language of the words, both following the settings. */
function Appearance({ children }: { children: ReactNode }) {
  const backend = useBackend();
  const system = useSystem();
  const { settings } = useSettings();
  useApplyTheme(backend, settings.theme, settings.nightTheme, settings.accent);
  const language = resolveLanguage(settings.language, system.uiLanguages);
  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);
  return (
    <I18nProvider choice={settings.language} uiLanguages={system.uiLanguages} regionLocale={system.regionLocale}>
      {children}
    </I18nProvider>
  );
}

function Page({ route, query, onQuery }: { route: Route; query: string; onQuery(query: string): void }) {
  switch (route.page) {
    case "timeline":
      return <TimelinePage />;
    case "albums":
      return <AlbumsPage tab={route.tab} query={query} onQuery={onQuery} />;
    case "album":
      return <AlbumPage album={route.album} />;
    case "settings":
      return <SettingsPage />;
  }
}

function Library() {
  const { route } = useNavigation();
  const [query, setQuery] = useState("");
  return (
    <div className="app">
      <Sidebar query={query} onQuery={setQuery} />
      <main className="main">
        <Page route={route} query={query} onQuery={setQuery} />
      </main>
    </div>
  );
}

function Shell() {
  const backend = useBackend();
  const { t } = useI18n();
  const { settings, failure } = useSettings();
  const toast = useToast();
  useShowWindow(backend);
  // Only a new failure is worth a toast, in the words of the moment.
  const say = useRef((error: unknown) => toast.show({ message: errorText(t, error), tone: "error" }));
  say.current = (error: unknown) => toast.show({ message: errorText(t, error), tone: "error" });
  useEffect(() => {
    if (failure) {
      say.current(failure);
    }
  }, [failure]);
  return (
    <>
      {settings.firstRunDone ? (
        <NavigationProvider>
          <Library />
          <ToastHost />
        </NavigationProvider>
      ) : (
        <>
          <FirstStart />
          <ToastHost />
        </>
      )}
    </>
  );
}

function BootFailed({ backend, error, onRetry }: { backend: Backend; error: unknown; onRetry(): void }) {
  useShowWindow(backend);
  const languages = typeof navigator === "undefined" ? [] : [...navigator.languages];
  const { t } = createI18n(resolveLanguage("system", languages), languages[0] ?? "en-GB");
  return (
    <div className="boot-failed">
      <div className="empty">
        <h2>{t.loadFailed}</h2>
        <p>{errorText(t, error)}</p>
        <button type="button" className="btn btn-primary" onClick={onRetry}>
          {t.tryAgain}
        </button>
      </div>
    </div>
  );
}

type Boot = { system: SystemInfo; settings: Settings } | { error: unknown };

export function App({ backend }: { backend: Backend }) {
  const [boot, setBoot] = useState<Boot | null>(null);
  const load = useCallback(() => {
    setBoot(null);
    Promise.all([backend.systemInfo(), backend.settings()]).then(
      ([system, settings]) => setBoot({ system, settings }),
      (error: unknown) => setBoot({ error }),
    );
  }, [backend]);
  useEffect(load, [load]);

  if (!boot) {
    return null;
  }
  if ("error" in boot) {
    return <BootFailed backend={backend} error={boot.error} onRetry={load} />;
  }
  return (
    <BackendProvider backend={backend}>
      <SystemProvider system={boot.system}>
        <SettingsProvider initial={boot.settings}>
          <Appearance>
            <ToastProvider>
              <LibraryProvider>
                <IndexStatusProvider>
                  <Shell />
                </IndexStatusProvider>
              </LibraryProvider>
            </ToastProvider>
          </Appearance>
        </SettingsProvider>
      </SystemProvider>
    </BackendProvider>
  );
}
