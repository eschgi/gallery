// The mock's files that are no photo or video, in every library folder: what phones sent to the files folder,
// Downloads\From phone, over the last weeks (mockReceive.ts lists this week's deliveries), in the UI's language, and a
// few beside the photos of a weekend. The files folder's own methods are what receiving uses.

import type { MockLanguage } from "./mockLibrary";
import type { DeviceKind, FileKind } from "./types";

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
  | "setup"
  | "booking"
  | "summit";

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
    booking: "Hut booking.pdf",
    summit: "At the summit.m4a",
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
    booking: "Hüttenreservierung.pdf",
    summit: "Auf dem Gipfel.m4a",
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
    booking: "Prenotazione rifugio.pdf",
    summit: "Sulla vetta.m4a",
  },
};

const KB = 1024;
const MB = 1024 * 1024;

/** Each file of the files folder: its kind, its size, and how many minutes ago it came; null for a phone no longer listed. */
const FILES: { key: MockFileKey; sizeBytes: number; minutesAgo: number; device: DeviceKind | null }[] = [
  { key: "boarding", sizeBytes: 230 * KB, minutesAgo: 20, device: "iPhone" },
  { key: "plans", sizeBytes: Math.round(12.4 * MB), minutesAgo: 20, device: "iPhone" },
  { key: "memo", sizeBytes: Math.round(1.2 * MB), minutesAgo: 20, device: "iPhone" },
  { key: "scan", sizeBytes: 640 * KB, minutesAgo: 112, device: "android" },
  { key: "contacts", sizeBytes: 4 * KB, minutesAgo: 112, device: "android" },
  { key: "tax", sizeBytes: Math.round(3.4 * MB), minutesAgo: 3 * 24 * 60 + 200, device: "iPhone" },
  { key: "invoice", sizeBytes: 410 * KB, minutesAgo: 3 * 24 * 60 + 202, device: "iPhone" },
  { key: "lease", sizeBytes: Math.round(1.8 * MB), minutesAgo: 9 * 24 * 60, device: null },
  { key: "hut", sizeBytes: 96 * KB, minutesAgo: 15 * 24 * 60, device: null },
  { key: "budget", sizeBytes: 22 * KB, minutesAgo: 15 * 24 * 60 + 5, device: null },
  { key: "recipes", sizeBytes: 28 * KB, minutesAgo: 15 * 24 * 60 + 9, device: null },
];

/** Beside the photos of a weekend, on its day: a day of the timeline holds photos and files. */
const BESIDE_PHOTOS: { key: MockFileKey; folder: string; sizeBytes: number; modifiedAt: string }[] = [
  {
    key: "booking",
    folder: "D:\\Photos\\2026\\2026-11 Alps weekend",
    sizeBytes: 180 * KB,
    modifiedAt: "2026-11-28T08:10:00Z",
  },
  {
    key: "summit",
    folder: "D:\\Photos\\2026\\2026-11 Alps weekend",
    sizeBytes: Math.round(2.6 * MB),
    modifiedAt: "2026-11-28T15:40:00Z",
  },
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

/** A file of the library that is no photo or video. */
export interface MockFile {
  id: number;
  name: string;
  /** The folder it is in, its whole path. */
  folderPath: string;
  kind: FileKind;
  sizeBytes: number;
  /** When Gallery first found it, RFC 3339. */
  addedAt: string;
  modifiedAt: string;
  stamp: number;
  /** The phone it came from, for what arrived. */
  device: DeviceKind | null;
}

export interface MockFiles {
  /** The files folder. */
  readonly folder: string;
  nameOf(key: MockFileKey): string;
  /** Every file, in any folder. */
  all(): MockFile[];
  byId(id: number): MockFile | undefined;
  /** A file of the files folder, by its name there. */
  has(name: string): boolean;
  get(name: string): MockFile | undefined;
  /** A file arrived in the files folder, or was kept: under its name, or a numbered one when that is taken. */
  add(name: string, sizeBytes: number, addedAt: string, device: DeviceKind | null): string;
  /** A file put into a folder, as a copy or a move does: under its name or a numbered one. Returns it. */
  place(file: Omit<MockFile, "id" | "name" | "folderPath">, name: string, folderPath: string): MockFile;
  /** Whether a name is taken in a folder, whatever its case. */
  taken(folderPath: string, name: string): boolean;
  remove(id: number): boolean;
  /** The files opened in their programs, and shown in Explorer, for the tests. */
  readonly opened: string[];
  readonly revealed: string[];
  choose(folder: string): void;
}

/** The names a file may take in a folder, in order: its own, then ` (2)`, ` (3)` before its extension. */
export function* namesFor(name: string): Generator<string> {
  const dot = name.lastIndexOf(".");
  const [stem, extension] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ""];
  yield name;
  for (let n = 2; ; n += 1) {
    yield `${stem} (${n})${extension}`;
  }
}

export function createMockFiles(language: MockLanguage): MockFiles {
  const names = NAMES[language];
  let folder = `C:\\Users\\Anna\\Downloads\\${FOLDER_NAMES[language]}`;
  const now = Date.now();
  const files = new Map<number, MockFile>();
  let nextId = 1;
  const store = (file: Omit<MockFile, "id">): MockFile => {
    const stored = { ...file, id: nextId };
    nextId += 1;
    files.set(stored.id, stored);
    return stored;
  };
  const make = (name: string, folderPath: string, sizeBytes: number, at: string, device: DeviceKind | null) =>
    store({
      name,
      folderPath,
      kind: fileKindOf(name),
      sizeBytes,
      addedAt: at,
      modifiedAt: at,
      stamp: Date.parse(at),
      device,
    });
  for (const file of FILES) {
    make(names[file.key], folder, file.sizeBytes, new Date(now - file.minutesAgo * 60_000).toISOString(), file.device);
  }
  for (const file of BESIDE_PHOTOS) {
    make(names[file.key], file.folder, file.sizeBytes, file.modifiedAt, null);
  }
  const inFolder = (path: string) => [...files.values()].filter((file) => file.folderPath === path);
  const taken = (path: string, name: string) =>
    inFolder(path).some((file) => file.name.toLowerCase() === name.toLowerCase());
  const freeName = (path: string, name: string) => {
    for (const candidate of namesFor(name)) {
      if (!taken(path, candidate)) {
        return candidate;
      }
    }
    return name;
  };
  const inFilesFolder = (name: string) => inFolder(folder).find((file) => file.name === name);
  return {
    get folder() {
      return folder;
    },
    nameOf: (key) => names[key],
    all: () => [...files.values()],
    byId: (id) => files.get(id),
    has: (name) => inFilesFolder(name) !== undefined,
    get: (name) => inFilesFolder(name),
    add(name, sizeBytes, addedAt, device) {
      return make(freeName(folder, name), folder, sizeBytes, addedAt, device).name;
    },
    place(file, name, folderPath) {
      return store({ ...file, name: freeName(folderPath, name), folderPath });
    },
    taken,
    remove: (id) => files.delete(id),
    opened: [],
    revealed: [],
    choose(chosen) {
      folder = chosen;
    },
  };
}
