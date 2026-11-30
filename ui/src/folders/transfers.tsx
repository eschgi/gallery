// Copies and moves as they go. Each runs under an id of its own, which the app's events name as they tell how far it
// is (`onTransferProgress`). One that takes longer than a moment shows a card at the bottom of the window: what goes
// where, files and bytes done of all, the time left, and Stop, which stops it between files and keeps what is done; on
// the page Folders a folder on its way fades, with how far it is.

import { LoaderCircle } from "lucide-react";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { TransferProgress } from "../api/types";
import { useI18n } from "../i18n/i18n";
import { useBackend } from "../state/app";
import "./folders.css";

/** How long a copy or a move runs before its card shows: a quick one only tells what it did, in a toast. */
export const SHOW_AFTER_MS = 600;

export interface RunningTransfer {
  id: number;
  kind: "copy" | "move";
  /** What goes, in words: a folder's name, or `9 items and 2 files`; empty for what was dropped from Explorer. */
  things: string;
  /** Where to: the folder's way in the library (`Archive › Weddings`), or its name. */
  where: string;
  /** The folders moving, which fade on the page Folders while they are on their way. */
  folders: readonly number[];
  /** What to know about it: that a move to another drive copies everything first. */
  note: string | null;
  progress: TransferProgress | null;
  startedAt: number;
  /** When the last progress came, which tells the time left. */
  progressAt: number;
  stopping: boolean;
}

export type NewTransfer = Pick<RunningTransfer, "kind" | "things" | "where" | "folders" | "note">;

interface Transfers {
  running: readonly RunningTransfer[];
  /** Starts following a transfer; returns the id it runs under. */
  begin(transfer: NewTransfer): number;
  end(id: number): void;
  stop(id: number): void;
}

const TransfersContext = createContext<Transfers | null>(null);

export function TransfersProvider({ children }: { children: ReactNode }) {
  const backend = useBackend();
  const [running, setRunning] = useState<readonly RunningTransfer[]>([]);
  const next = useRef(1);
  useEffect(
    () =>
      backend.onTransferProgress((id, progress) =>
        setRunning((list) =>
          list.map((each) => (each.id === id ? { ...each, progress, progressAt: Date.now() } : each)),
        ),
      ),
    [backend],
  );
  const begin = useCallback((transfer: NewTransfer) => {
    const id = next.current;
    next.current += 1;
    const now = Date.now();
    const started: RunningTransfer = { ...transfer, id, progress: null, startedAt: now, progressAt: now, stopping: false };
    setRunning((list) => [...list, started]);
    return id;
  }, []);
  const end = useCallback((id: number) => setRunning((list) => list.filter((each) => each.id !== id)), []);
  const stop = useCallback(
    (id: number) => {
      setRunning((list) => list.map((each) => (each.id === id ? { ...each, stopping: true } : each)));
      void backend.stopTransfer(id).catch(() => undefined);
    },
    [backend],
  );
  const value = useMemo(() => ({ running, begin, end, stop }), [running, begin, end, stop]);
  return <TransfersContext.Provider value={value}>{children}</TransfersContext.Provider>;
}

/** Outside the provider (a page drawn alone): transfers run, and nothing follows them. */
const UNFOLLOWED: Transfers = { running: [], begin: () => 0, end: () => undefined, stop: () => undefined };

export function useTransfers(): Transfers {
  return useContext(TransfersContext) ?? UNFOLLOWED;
}

/** How far a transfer is, 0 to 1: by its bytes, else by its files. */
export function shareOf(progress: TransferProgress | null): number {
  if (!progress) {
    return 0;
  }
  if (progress.bytesTotal > 0) {
    return Math.min(1, progress.bytesDone / progress.bytesTotal);
  }
  return progress.filesTotal > 0 ? Math.min(1, progress.filesDone / progress.filesTotal) : 0;
}

/** The folders on their way, with how far each is, once their transfer shows. */
export function useFoldersOnTheWay(): ReadonlyMap<number, number> {
  const { running } = useTransfers();
  const shown = useShown(running);
  return useMemo(() => {
    const onTheWay = new Map<number, number>();
    for (const transfer of shown) {
      for (const folder of transfer.folders) {
        onTheWay.set(folder, shareOf(transfer.progress));
      }
    }
    return onTheWay;
  }, [shown]);
}

/** The transfers that have run longer than a moment; drawn again when the next one gets there. */
function useShown(running: readonly RunningTransfer[]): readonly RunningTransfer[] {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const waiting = running.filter((each) => now - each.startedAt < SHOW_AFTER_MS);
    if (waiting.length === 0) {
      return undefined;
    }
    const soonest = Math.min(...waiting.map((each) => each.startedAt + SHOW_AFTER_MS));
    const timer = setTimeout(() => setNow(Date.now()), Math.max(0, soonest - Date.now()) + 10);
    return () => clearTimeout(timer);
  }, [running, now]);
  return useMemo(() => running.filter((each) => now - each.startedAt >= SHOW_AFTER_MS), [running, now]);
}

/** The card of the first transfer that takes long, at the bottom of the window. */
export function TransferCard() {
  const { t, f } = useI18n();
  const { running, stop } = useTransfers();
  const shown = useShown(running)[0] ?? null;
  // A toast makes room for the card above it.
  useEffect(() => {
    document.body.toggleAttribute("data-transfer-card", shown !== null);
    return () => document.body.removeAttribute("data-transfer-card");
  }, [shown]);
  if (!shown) {
    return null;
  }
  const { progress } = shown;
  const share = shareOf(progress);
  // What was dropped from Explorer goes unnamed.
  const title =
    shown.things === ""
      ? shown.kind === "copy"
        ? t.transferCopyingDropped(shown.where)
        : t.transferMovingDropped(shown.where)
      : shown.kind === "copy"
        ? t.transferCopying(shown.things, shown.where)
        : t.transferMoving(shown.things, shown.where);
  const seconds = (shown.progressAt - shown.startedAt) / 1000;
  const detail = progress
    ? [
        t.filesOf(progress.filesDone, progress.filesTotal),
        t.transferBytes(f.bytes(progress.bytesDone), f.bytes(progress.bytesTotal)),
        share > 0.02 && share < 1 ? t.timeLeft((seconds * (1 - share)) / share) : null,
      ]
        .filter((part) => part !== null)
        .join(" · ")
    : t.transferPreparing;
  return (
    <section className="transfer-card" aria-label={title}>
      <div className="transfer-card-head">
        <LoaderCircle size={16} strokeWidth={2} className="transfer-card-spin" aria-hidden />
        <span className="transfer-card-title" title={title}>
          {title}
        </span>
        <span className="transfer-card-share">{f.percent(share)}</span>
        <button
          type="button"
          className="btn btn-outline btn-sm"
          disabled={shown.stopping}
          onClick={() => stop(shown.id)}
        >
          {shown.stopping ? t.transferStopping : t.transferStop}
        </button>
      </div>
      <div
        className="index-progress"
        role="progressbar"
        aria-label={title}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(share * 100)}
      >
        <span style={{ width: `${share * 100}%` }} />
      </div>
      <div className="transfer-card-detail" role="status">
        {detail}
      </div>
      {shown.note && <div className="transfer-card-note">{shown.note}</div>}
    </section>
  );
}
