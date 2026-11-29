// The files folder in the mock: Downloads\From phone, with what phones sent over the last weeks (mockReceive.ts lists
// this week's deliveries), in the UI's language, and a program held in the data folder until it is kept.

import type { MockLanguage } from "./mockLibrary";
import type { DeviceKind, FileEntry, FileKind } from "./types";

/** The folder's name, as the app makes it in the UI's language (app/src/words.rs). */
export const FOLDER_NAMES: Record<MockLanguage, string> = { en: "From phone", de: "Vom Handy", it: "Dal telefono" };

export type MockFileKey =
  | "lease"
  | "boarding"
  | "plans"
  | "memo"
  | "contacts"
  | "scan"
  | "tax"
  | "invoice"
  | "hut"
  | "budget"
  | "recipes"
  | "setup";

const NAMES: Record<MockLanguage, Record<MockFileKey, string>> = {
  en: {
    lease: "Lease agreement.pdf",
    boarding: "Boarding pass.pdf",
    plans: "Holiday plans.zip",
    memo: "Voice memo 14.m4a",
    contacts: "Contacts.vcf",
    scan: "Scan_0012.pdf",
    tax: "Tax return 2025.pdf",
    invoice: "Electrician invoice.pdf",
    hut: "Alps hut tour.gpx",
    budget: "Budget 2026.xlsx",
    recipes: "Recipes from Grandma.docx",
    setup: "setup.exe",
  },
  de: {
    lease: "Mietvertrag.pdf",
    boarding: "Bordkarte.pdf",
    plans: "Urlaubspläne.zip",
    memo: "Sprachmemo 14.m4a",
    contacts: "Kontakte.vcf",
    scan: "Scan_0012.pdf",
    tax: "Steuererklärung 2025.pdf",
    invoice: "Rechnung Elektriker.pdf",
    hut: "Hüttentour Alpen.gpx",
    budget: "Budget 2026.xlsx",
    recipes: "Omas Rezepte.docx",
    setup: "setup.exe",
  },
  it: {
    lease: "Contratto di affitto.pdf",
    boarding: "Carta d’imbarco.pdf",
    plans: "Piani per le vacanze.zip",
    memo: "Memo vocale 14.m4a",
    contacts: "Contatti.vcf",
    scan: "Scan_0012.pdf",
    tax: "Dichiarazione dei redditi 2025.pdf",
    invoice: "Fattura elettricista.pdf",
    hut: "Giro dei rifugi Alpi.gpx",
    budget: "Budget 2026.xlsx",
    recipes: "Ricette della nonna.docx",
    setup: "setup.exe",
  },
};

const KB = 1024;
const MB = 1024 * 1024;

/** Each file: its kind, its size, and how many minutes ago it came; null for a phone no longer listed. */
const FILES: { key: MockFileKey; kind: FileKind; sizeBytes: number; minutesAgo: number; device: DeviceKind | null }[] = [
  { key: "boarding", kind: "pdf", sizeBytes: 230 * KB, minutesAgo: 20, device: "iPhone" },
  { key: "plans", kind: "archive", sizeBytes: Math.round(12.4 * MB), minutesAgo: 20, device: "iPhone" },
  { key: "memo", kind: "audio", sizeBytes: Math.round(1.2 * MB), minutesAgo: 20, device: "iPhone" },
  { key: "scan", kind: "pdf", sizeBytes: 640 * KB, minutesAgo: 112, device: "android" },
  { key: "contacts", kind: "other", sizeBytes: 4 * KB, minutesAgo: 112, device: "android" },
  { key: "tax", kind: "pdf", sizeBytes: Math.round(3.4 * MB), minutesAgo: 3 * 24 * 60 + 200, device: "iPhone" },
  { key: "invoice", kind: "pdf", sizeBytes: 410 * KB, minutesAgo: 3 * 24 * 60 + 202, device: "iPhone" },
  { key: "lease", kind: "pdf", sizeBytes: Math.round(1.8 * MB), minutesAgo: 9 * 24 * 60, device: null },
  { key: "hut", kind: "other", sizeBytes: 96 * KB, minutesAgo: 15 * 24 * 60, device: null },
  { key: "budget", kind: "spreadsheet", sizeBytes: 22 * KB, minutesAgo: 15 * 24 * 60 + 5, device: null },
  { key: "recipes", kind: "document", sizeBytes: 28 * KB, minutesAgo: 15 * 24 * 60 + 9, device: null },
];

/** What a file's name says it is, as the core's `files::file_kind` tells. */
export function fileKindOf(name: string): FileKind {
  const extension = name.includes(".") ? name.slice(name.lastIndexOf(".") + 1).toLowerCase() : "";
  if (/^(jpe?g|png|gif|webp|avif|bmp|heic|heif|tiff?|dng)$/.test(extension)) return "photo";
  if (/^(mp4|m4v|mov|3gp|webm|mkv|avi)$/.test(extension)) return "video";
  if (/^(exe|msi|bat|cmd|ps1|vbs|js|lnk|url|scr|com|reg)$/.test(extension)) return "program";
  if (extension === "pdf") return "pdf";
  if (/^(docx?|odt|rtf|txt|md|pages)$/.test(extension)) return "document";
  if (/^(xlsx?|ods|csv|numbers)$/.test(extension)) return "spreadsheet";
  if (/^(pptx?|odp|key)$/.test(extension)) return "presentation";
  if (/^(mp3|m4a|aac|wav|flac|ogg|opus)$/.test(extension)) return "audio";
  if (/^(zip|rar|7z|tar|gz)$/.test(extension)) return "archive";
  return "other";
}

const pad = (value: number) => String(value).padStart(2, "0");

/** The day of an instant on this PC's clock, as the core gives it. */
function localDay(iso: string): string {
  const date = new Date(iso);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function fileEntry(name: string, sizeBytes: number, addedAt: string, device: DeviceKind | null): FileEntry {
  return {
    name,
    sizeBytes,
    kind: fileKindOf(name),
    addedAt,
    addedDay: localDay(addedAt),
    modifiedAt: addedAt,
    stamp: Date.parse(addedAt),
    device,
  };
}

export interface MockFiles {
  readonly folder: string;
  nameOf(key: MockFileKey): string;
  list(): FileEntry[];
  has(name: string): boolean;
  get(name: string): FileEntry | undefined;
  /** A file arrived, or was kept: under its name, or a numbered one when that is taken. Returns its name. */
  add(name: string, sizeBytes: number, addedAt: string, device: DeviceKind | null): string;
  remove(name: string): boolean;
  /** The files opened in their programs, and shown in Explorer, for the tests. */
  readonly opened: string[];
  readonly revealed: string[];
  choose(folder: string): void;
}

export function createMockFiles(language: MockLanguage): MockFiles {
  const names = NAMES[language];
  let folder = `C:\\Users\\Anna\\Downloads\\${FOLDER_NAMES[language]}`;
  const now = Date.now();
  const files = new Map<string, FileEntry>();
  for (const file of FILES) {
    const name = names[file.key];
    files.set(name, fileEntry(name, file.sizeBytes, new Date(now - file.minutesAgo * 60_000).toISOString(), file.device));
  }
  const freeName = (name: string) => {
    if (!files.has(name)) {
      return name;
    }
    const dot = name.lastIndexOf(".");
    const [stem, extension] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ""];
    for (let n = 2; ; n += 1) {
      const candidate = `${stem} (${n})${extension}`;
      if (!files.has(candidate)) {
        return candidate;
      }
    }
  };
  return {
    get folder() {
      return folder;
    },
    nameOf: (key) => names[key],
    list: () =>
      [...files.values()]
        .sort((a, b) => b.addedAt.localeCompare(a.addedAt) || a.name.localeCompare(b.name))
        .map((file) => ({ ...file })),
    has: (name) => files.has(name),
    get: (name) => files.get(name),
    add(name, sizeBytes, addedAt, device) {
      const free = freeName(name);
      files.set(free, fileEntry(free, sizeBytes, addedAt, device));
      return free;
    },
    remove: (name) => files.delete(name),
    opened: [],
    revealed: [],
    choose(chosen) {
      folder = chosen;
    },
  };
}
