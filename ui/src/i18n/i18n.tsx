// The language the UI speaks: the dictionary of the chosen language and a formatter in its locale, for every component
// through useI18n(). A change applies at once.

import { createContext, useContext, useMemo, type ReactNode } from "react";
import { makeDe } from "./de";
import { makeEn, type Dictionary } from "./en";
import { buildLocale, createFormatter, resolveLanguage, type Formatter, type Language } from "./format";
import { makeIt } from "./it";

export interface I18n {
  language: Language;
  locale: string;
  t: Dictionary;
  f: Formatter;
}

const MAKERS: Record<Language, (f: Formatter) => Dictionary> = { en: makeEn, de: makeDe, it: makeIt };

export function createI18n(language: Language, regionLocale: string): I18n {
  const locale = buildLocale(language, regionLocale);
  const f = createFormatter(language, locale);
  return { language, locale, t: MAKERS[language](f), f };
}

const I18nContext = createContext<I18n | null>(null);

export function I18nProvider({
  choice,
  uiLanguages,
  regionLocale,
  children,
}: {
  choice: string;
  uiLanguages: readonly string[];
  regionLocale: string;
  children: ReactNode;
}) {
  const language = resolveLanguage(choice, uiLanguages);
  const value = useMemo(() => createI18n(language, regionLocale), [language, regionLocale]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18n {
  const value = useContext(I18nContext);
  if (!value) {
    throw new Error("useI18n outside I18nProvider");
  }
  return value;
}
