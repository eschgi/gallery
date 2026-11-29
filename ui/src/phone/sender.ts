// Sending from the phone: Uppy without its own screens, as in Share (https://github.com/eschgi/share, web/src/
// uploader.ts). tus sends each file in pieces of the size Gallery says, three files at a time, and tries a failed piece
// again after 0, 1, 3, 5, 10, 20, 30 and 60 seconds; an answer that trying again cannot change ends the file instead.
// Golden Retriever keeps the queue when the page closes: files of up to 20 MiB come back by themselves, larger ones
// must be chosen again and go on where they stopped (a service worker would keep those too, but needs HTTPS).

import Uppy, { type Body, type Meta, type UppyFile } from "@uppy/core";
import GoldenRetriever, { type GoldenRetrieverOptions } from "@uppy/golden-retriever";
import Tus from "@uppy/tus";

/** What /api/info says. */
export interface PhoneInfo {
  computer: string;
  /** The upload folder's parent and itself, for photos and videos: Pictures › From phone. */
  folder: string;
  /** The same of the folder for every other file: Downloads › From phone. */
  filesFolder: string;
  /** The extensions of what waits on the PC until someone there keeps it: programs, scripts, shortcuts. */
  held: string[];
  password: boolean;
  /** Whether this phone may send now: without a password always, with one once it gave it. */
  allowed: boolean;
  chunkSize: number;
  version: string;
}

export type RowState = "waiting" | "sending" | "sent" | "failed" | "ghost";
export type Failure = "noSpace" | "tooLargeForDrive" | "tooMany" | "other";

export interface Row {
  id: string;
  name: string;
  type: string;
  size: number;
  sent: number;
  state: RowState;
  failure: Failure | null;
  /** The file itself, for its preview; none for a file that came back without its data. */
  data: Blob | null;
}

export interface Snapshot {
  rows: Row[];
  total: number;
  done: number;
  failed: number;
  ghosts: number;
  bytesTotal: number;
  bytesDone: number;
  /** At the speed of the last moments; none until that is known. */
  secondsLeft: number | null;
  /** Nothing moved for a while although files wait: the PC does not answer. */
  stalled: boolean;
  /** The queue came back after the page closed, with files to choose again. */
  restored: boolean;
}

export interface Sender {
  snapshot(): Snapshot;
  /** Queues files; they start once the phone may send. */
  add(files: File[]): void;
  /** The phone may send now: its password was given. */
  allow(): void;
  retryFailed(): void;
  /** Gives up the files that would have to be chosen again; the rest goes on. */
  skipGhosts(): void;
  /** Forgets every file, for Send more. */
  clear(): void;
  subscribe(listener: () => void): () => void;
  dispose(): void;
}

export interface SenderEvents {
  /** Gallery no longer takes this phone's session: it gives the password again, or opens the page anew. */
  onSessionEnded(code: string | undefined): void;
}

const MiB = 1024 * 1024;
const RETRY_DELAYS = [0, 1000, 3000, 5000, 10000, 20000, 30000, 60000, 60000, 60000];
/** No byte for this long while files wait: the PC is not answering. */
const STALLED_MS = 12_000;

/** The error code in Gallery's JSON answer: `{"error": {"code": …}}`. */
export function errorCode(body: string | undefined | null): string | undefined {
  if (!body) {
    return undefined;
  }
  try {
    const parsed = JSON.parse(body) as { error?: { code?: unknown } };
    return typeof parsed.error?.code === "string" ? parsed.error.code : undefined;
  } catch {
    return undefined;
  }
}

/** What an answer that trying again cannot change means for the file; none for one worth trying again. */
export function refusal(status: number, code: string | undefined): Failure | null {
  if (code === "no_space") {
    return "noSpace";
  }
  if (code === "too_large_for_drive") {
    return "tooLargeForDrive";
  }
  if (code === "too_many_uploads") {
    return "tooMany";
  }
  if (status === 400 || status === 403 || status === 413 || status === 415) {
    return "other";
  }
  return null;
}

/** The batch a file was chosen in: Gallery's page From phone says "sending 9 of 14" from it. */
interface Batch {
  id: string;
  files: number;
  bytes: number;
}

function batchId(): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function createSender(info: PhoneInfo, events: SenderEvents, keepQueue = true): Sender {
  const uppy = new Uppy<Meta, Body>({ id: "gallery", autoProceed: false, allowMultipleUploadBatches: true });
  const failures = new Map<string, Failure>();
  const listeners = new Set<() => void>();
  let allowed = info.allowed;
  let batch: Batch | null = null;
  let restored = false;
  let samples: { at: number; bytes: number }[] = [];
  let lastMoved = Date.now();
  let lastBytes = 0;
  let sessionEnded = false;

  uppy.use(Tus, {
    endpoint: new URL("/tus/", location.href).href,
    chunkSize: info.chunkSize,
    limit: 3,
    retryDelays: RETRY_DELAYS,
    removeFingerprintOnSuccess: true,
    allowedMetaFields: ["name", "type", "lastModified", "batch", "batchFiles", "batchBytes"],
    onShouldRetry: (error, _attempt, _options, next) => {
      const status = error.originalResponse?.getStatus() ?? 0;
      const code = errorCode(error.originalResponse?.getBody());
      if (status === 401) {
        endSession(code);
        return false;
      }
      return refusal(status, code) === null && next(error);
    },
  });
  if (keepQueue) {
    uppy.use(GoldenRetriever, {
      serviceWorker: false,
      expires: 7 * 24 * 60 * 60 * 1000,
      // Passed on to the IndexedDB store; the type lists only some of its options.
      indexedDB: { maxFileSize: 20 * MiB, maxTotalSize: 500 * MiB } as GoldenRetrieverOptions["indexedDB"],
    });
  }

  const changed = () => {
    for (const listener of listeners) {
      listener();
    }
  };

  function endSession(code: string | undefined) {
    if (sessionEnded) {
      return;
    }
    sessionEnded = true;
    allowed = false;
    uppy.pauseAll();
    events.onSessionEnded(code);
  }

  function start() {
    if (!allowed || sessionEnded) {
      return;
    }
    const waiting = uppy.getFiles().some((file) => !file.progress.uploadStarted && !file.isGhost && !file.error);
    if (waiting) {
      void uppy.upload().catch(() => undefined);
    }
  }

  uppy.on("file-added", (file) => {
    if (file.data instanceof File) {
      uppy.setFileMeta(file.id, { lastModified: String(file.data.lastModified) });
    }
  });
  uppy.on("upload-error", (file, error, response) => {
    if (!file) {
      return;
    }
    const status = response?.status ?? (error as { originalResponse?: { getStatus(): number } }).originalResponse?.getStatus() ?? 0;
    const body = (error as { originalResponse?: { getBody(): string } }).originalResponse?.getBody();
    failures.set(file.id, refusal(status, errorCode(body)) ?? "other");
    changed();
  });
  uppy.on("upload-success", (file) => {
    if (file) {
      failures.delete(file.id);
    }
    if (uppy.getFiles().every((each) => each.progress.uploadComplete || each.error)) {
      batch = null;
    }
  });
  uppy.on("state-update", changed);
  uppy.on("restored", () => {
    const ghosts = uppy.getFiles().filter((file) => file.isGhost).length;
    restored = ghosts > 0;
    // What came back with its data goes on at once; the ghosts wait to be chosen again.
    uppy.emit("restore-confirmed");
    changed();
  });

  const rowOf = (file: UppyFile<Meta, Body>): Row => {
    const progress = file.progress;
    const size = file.size ?? 0;
    const failure = file.error ? (failures.get(file.id) ?? "other") : null;
    const state: RowState = file.isGhost
      ? "ghost"
      : failure
        ? "failed"
        : progress.uploadComplete
          ? "sent"
          : progress.uploadStarted
            ? "sending"
            : "waiting";
    return {
      id: file.id,
      name: file.name ?? "",
      type: file.type ?? "",
      size,
      sent: progress.uploadComplete ? size : (progress.bytesUploaded || 0),
      state,
      failure,
      data: file.data instanceof Blob ? file.data : null,
    };
  };

  const snapshot = (): Snapshot => {
    const rows = uppy.getFiles().map(rowOf);
    let bytesTotal = 0;
    let bytesDone = 0;
    for (const row of rows) {
      bytesTotal += row.size;
      bytesDone += row.sent;
    }
    const now = Date.now();
    if (bytesDone !== lastBytes) {
      lastBytes = bytesDone;
      lastMoved = now;
    }
    samples = [...samples.filter((sample) => now - sample.at < 10_000), { at: now, bytes: bytesDone }];
    const first = samples[0]!;
    const seconds = (now - first.at) / 1000;
    const rate = seconds >= 2 && bytesDone > first.bytes ? (bytesDone - first.bytes) / seconds : null;
    const pending = rows.some((row) => row.state === "waiting" || row.state === "sending");
    return {
      rows,
      total: rows.length,
      done: rows.filter((row) => row.state === "sent").length,
      failed: rows.filter((row) => row.state === "failed").length,
      ghosts: rows.filter((row) => row.state === "ghost").length,
      bytesTotal,
      bytesDone,
      secondsLeft: rate === null ? null : Math.ceil((bytesTotal - bytesDone) / rate),
      stalled: allowed && pending && now - lastMoved > STALLED_MS,
      restored,
    };
  };

  // The time left and a PC that stopped answering change without an event.
  const ticker = setInterval(changed, 1000);

  return {
    snapshot,
    add(files) {
      if (files.length === 0) {
        return;
      }
      // Files chosen again for ghosts take their place and go on where they stopped.
      const ghosts = uppy.getFiles().filter((file) => file.isGhost);
      const rest: File[] = [];
      for (const file of files) {
        const ghost = ghosts.find(
          (candidate) => candidate.isGhost && candidate.name === file.name && candidate.size === file.size,
        );
        if (ghost) {
          uppy.setFileState(ghost.id, { data: file, isGhost: false, error: null });
          void uppy.retryUpload(ghost.id).catch(() => undefined);
        } else {
          rest.push(file);
        }
      }
      restored = uppy.getFiles().some((file) => file.isGhost);
      if (rest.length > 0) {
        const added = rest.reduce((sum, file) => sum + file.size, 0);
        batch = batch ? { ...batch, files: batch.files + rest.length, bytes: batch.bytes + added } : { id: batchId(), files: rest.length, bytes: added };
        const meta = { batch: batch.id, batchFiles: String(batch.files), batchBytes: String(batch.bytes) };
        // The files still waiting say the new count too.
        for (const file of uppy.getFiles()) {
          if (!file.progress.uploadStarted && file.meta.batch === batch.id) {
            uppy.setFileMeta(file.id, meta);
          }
        }
        try {
          uppy.addFiles(rest.map((file) => ({ name: file.name, type: file.type, data: file, source: "Local", meta })));
        } catch {
          // A file picked twice is left out, by Uppy's own rule.
        }
      }
      start();
      changed();
    },
    allow() {
      allowed = true;
      if (sessionEnded) {
        sessionEnded = false;
        uppy.resumeAll();
        for (const file of uppy.getFiles()) {
          if (file.error && !file.isGhost) {
            void uppy.retryUpload(file.id).catch(() => undefined);
          }
        }
      }
      start();
      changed();
    },
    retryFailed() {
      for (const file of uppy.getFiles()) {
        if (file.error && !file.isGhost) {
          failures.delete(file.id);
          void uppy.retryUpload(file.id).catch(() => undefined);
        }
      }
      changed();
    },
    skipGhosts() {
      for (const file of uppy.getFiles()) {
        if (file.isGhost) {
          uppy.removeFile(file.id);
        }
      }
      restored = false;
      changed();
    },
    clear() {
      failures.clear();
      batch = null;
      restored = false;
      uppy.cancelAll();
      changed();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    dispose() {
      clearInterval(ticker);
      listeners.clear();
      uppy.destroy();
    },
  };
}
