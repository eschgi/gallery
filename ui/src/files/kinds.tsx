// What a file is, for the page Files, the search and From phone: its icon, and its type as Windows names it (a Word
// document, a ZIP archive) where that is better known than its kind (a document, an archive).

import {
  AppWindow,
  Calendar,
  Contact,
  File,
  FileArchive,
  FileAudio,
  FileImage,
  FileSpreadsheet,
  FileText,
  FileVideo,
  Presentation,
  Route,
} from "lucide-react";
import type { FileKind } from "../api/types";
import type { Dictionary } from "../i18n/en";

/** The extension, lowercase without its dot; empty when there is none. */
export function extensionOf(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
}

/** The name split before its extension, so that a long name keeps its extension in sight. */
export function splitName(name: string): { stem: string; extension: string } {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? { stem: name.slice(0, dot), extension: name.slice(dot) } : { stem: name, extension: "" };
}

/** A Word document, a ZIP archive, a PDF; an unknown file by its extension: JSON file. */
export function typeLabel(t: Dictionary, name: string, kind: FileKind): string {
  const extension = extensionOf(name);
  const known = t.fileTypes[extension];
  if (known) {
    return known;
  }
  if (kind === "other" && extension) {
    return t.otherFileType(extension.toUpperCase());
  }
  return t.fileKinds[kind];
}

export function FileKindIcon({ name, kind, size = 22 }: { name: string; kind: FileKind; size?: number }) {
  const props = { size, strokeWidth: 1.75, "aria-hidden": true } as const;
  switch (extensionOf(name)) {
    case "vcf":
      return <Contact {...props} />;
    case "gpx":
    case "kml":
      return <Route {...props} />;
    case "ics":
      return <Calendar {...props} />;
  }
  switch (kind) {
    case "photo":
      return <FileImage {...props} />;
    case "video":
      return <FileVideo {...props} />;
    case "pdf":
    case "document":
      return <FileText {...props} />;
    case "spreadsheet":
      return <FileSpreadsheet {...props} />;
    case "presentation":
      return <Presentation {...props} />;
    case "audio":
      return <FileAudio {...props} />;
    case "archive":
      return <FileArchive {...props} />;
    case "program":
      return <AppWindow {...props} />;
    case "other":
      return <File {...props} />;
  }
}

/** A short badge for a file's kind, as the page From phone shows a file on its way: PDF, ZIP, M4A. */
export function badgeOf(name: string): string {
  return extensionOf(name).toUpperCase().slice(0, 4);
}
