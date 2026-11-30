// The phone's page (docs/ui.md, The phone's page): what the phone's browser opens from the QR code on the page From
// phone. It sends photos and videos to Gallery on the PC, nothing else: no app, no account, the password only when
// Gallery asks for one.

import {
  AppWindow,
  CircleAlert,
  File as FileIcon,
  Folder,
  Image as ImageIcon,
  Images,
  RefreshCw,
  Upload,
  Video,
  WifiOff,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { createSender, type PhoneInfo, type Row, type Sender, type SenderEvents, type Snapshot } from "./sender";
import { phoneLanguage, phoneWords, type PhoneWords } from "./words";

export interface PhoneApi {
  info(): Promise<PhoneInfo>;
  givePassword(password: string): Promise<"accepted" | "wrong" | "wait">;
}

export const httpApi: PhoneApi = {
  async info() {
    const response = await fetch("/api/info", { cache: "no-store", credentials: "same-origin" });
    if (!response.ok) {
      throw new Error(`info: ${response.status}`);
    }
    return (await response.json()) as PhoneInfo;
  },
  async givePassword(password) {
    const response = await fetch("/api/session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password }),
      credentials: "same-origin",
    });
    return response.status === 204 ? "accepted" : response.status === 429 ? "wait" : "wrong";
  },
};

/** The picker of the phone: its photos, its camera and its files, any number at once. */
function FilePicker({
  label,
  className,
  disabled,
  accept,
  beforeOpen,
  onFiles,
}: {
  label: string;
  className: string;
  disabled?: boolean;
  accept?: string;
  beforeOpen?(): void;
  onFiles(files: File[]): void;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <input
        ref={input}
        type="file"
        multiple
        hidden
        // No accept for the first choice: with image/* an iPhone hands over JPEG copies instead of its HEIC files.
        accept={accept}
        onChange={(event) => {
          const files = Array.from(event.currentTarget.files ?? []);
          // The same files can be chosen again later.
          event.currentTarget.value = "";
          if (files.length > 0) {
            onFiles(files);
          }
        }}
      />
      <button
        type="button"
        className={className}
        disabled={disabled}
        onClick={() => {
          beforeOpen?.();
          input.current?.click();
        }}
      >
        <Images size={20} strokeWidth={2} aria-hidden />
        {label}
      </button>
    </>
  );
}

function Preview({ row }: { row: Row }) {
  const [failed, setFailed] = useState(false);
  const url = useMemo(
    () => (row.data && row.type.startsWith("image/") ? URL.createObjectURL(row.data) : null),
    [row.data, row.type],
  );
  useEffect(
    () => () => {
      if (url) {
        URL.revokeObjectURL(url);
      }
    },
    [url],
  );
  if (url && !failed) {
    return (
      <img className="phone-thumb" src={url} alt="" loading="lazy" decoding="async" onError={() => setFailed(true)} />
    );
  }
  return (
    <span className="phone-thumb phone-thumb-empty" aria-hidden>
      {row.type.startsWith("video/") ? (
        <Video size={18} strokeWidth={2} />
      ) : row.type.startsWith("image/") ? (
        <ImageIcon size={18} strokeWidth={2} />
      ) : (
        <FileIcon size={18} strokeWidth={2} />
      )}
    </span>
  );
}

/** Whether the PC holds a file of this name until someone there keeps it. */
function isHeld(name: string, held: readonly string[]): boolean {
  const dot = name.lastIndexOf(".");
  return dot > 0 && held.includes(name.slice(dot + 1).toLowerCase());
}

function Rows({ rows, words, info }: { rows: readonly Row[]; words: PhoneWords; info: PhoneInfo }) {
  return (
    <ul className="phone-rows">
      {rows.map((row) => {
        const share = row.size > 0 ? row.sent / row.size : 0;
        const state =
          row.state === "sent"
            ? words.sent
            : row.state === "failed"
              ? words.failures[row.failure ?? "other"]
              : row.state === "sending"
                ? `${Math.round(share * 100)} %`
                : words.waiting;
        return (
          <li key={row.id} className="phone-row" data-state={row.state}>
            <Preview row={row} />
            <div className="phone-row-text">
              <span className="phone-row-name">{row.name}</span>
              <span className="phone-row-meta">
                {isHeld(row.name, info.held ?? []) ? words.heldMeta(words.size(row.size), info.computer) : words.size(row.size)}
              </span>
              {row.state === "sending" && (
                <span className="phone-progress phone-progress-thin" aria-hidden>
                  <span style={{ width: `${share * 100}%` }} />
                </span>
              )}
            </div>
            <span className="phone-row-state">{state}</span>
          </li>
        );
      })}
    </ul>
  );
}

function useSnapshot(sender: Sender | null): Snapshot | null {
  const [, setVersion] = useState(0);
  useEffect(() => (sender ? sender.subscribe(() => setVersion((version) => version + 1)) : undefined), [sender]);
  return sender ? sender.snapshot() : null;
}

export function PhoneApp({
  api = httpApi,
  makeSender = createSender,
  languages = typeof navigator === "undefined" ? ["en"] : navigator.languages,
}: {
  api?: PhoneApi;
  makeSender?(info: PhoneInfo, events: SenderEvents): Sender;
  languages?: readonly string[];
}) {
  const language = phoneLanguage(languages);
  const words = useMemo(() => phoneWords(language), [language]);
  const [info, setInfo] = useState<PhoneInfo | null>(null);
  const [unreachable, setUnreachable] = useState(false);
  const [sender, setSender] = useState<Sender | null>(null);
  const [password, setPassword] = useState("");
  const [passwordState, setPasswordState] = useState<"idle" | "checking" | "wrong" | "wait">("idle");
  const snapshot = useSnapshot(sender);

  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);

  // One sender for the page's life, made when the page's facts first arrive. Gallery ending the session asks for them
  // again: the password, or a session the browser lost.
  const made = useRef<Sender | null>(null);
  const load = useCallback(() => {
    api.info().then(
      (fresh) => {
        setInfo(fresh);
        if (made.current === null) {
          made.current = makeSender(fresh, {
            onSessionEnded: () => {
              api.info().then(
                (again) => {
                  setInfo(again);
                  if (again.allowed) {
                    made.current?.allow();
                  }
                },
                () => setUnreachable(true),
              );
            },
          });
          setSender(made.current);
        }
      },
      () => setUnreachable(true),
    );
  }, [api, makeSender]);
  useEffect(load, [load]);
  useEffect(() => () => sender?.dispose(), [sender]);

  const needsPassword = info !== null && info.password && !info.allowed;
  const submitPassword = () => {
    if (!needsPassword || password.trim() === "" || passwordState === "checking") {
      return;
    }
    setPasswordState("checking");
    api.givePassword(password).then(
      (outcome) => {
        if (outcome === "accepted") {
          setPasswordState("idle");
          setPassword("");
          setInfo((current) => (current ? { ...current, allowed: true } : current));
          sender?.allow();
        } else {
          setPasswordState(outcome);
        }
      },
      () => setPasswordState("wrong"),
    );
  };
  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    submitPassword();
  };

  const header = (
    <header className="phone-header">
      <span className="phone-brand-mark" aria-hidden>
        <ImageIcon size={16} strokeWidth={2.25} />
      </span>
      <span className="phone-brand">Gallery</span>
      {info && (
        <span className="phone-chip">
          <span className="phone-dot" aria-hidden />
          {info.computer}
        </span>
      )}
    </header>
  );
  const footer = (
    <footer className="phone-footer">
      <CircleAlert size={16} strokeWidth={2} aria-hidden />
      <span>{words.keepOpen}</span>
    </footer>
  );

  if (unreachable) {
    return (
      <div className="phone">
        {header}
        <main className="phone-main phone-center">
          <span className="phone-icon" aria-hidden>
            <WifiOff size={30} strokeWidth={2} />
          </span>
          <h1>{words.unreachableTitle}</h1>
          <p className="phone-text">{words.unreachableText}</p>
          <button
            type="button"
            className="btn btn-primary phone-big"
            onClick={() => {
              setUnreachable(false);
              load();
            }}
          >
            <RefreshCw size={20} strokeWidth={2} aria-hidden />
            {words.tryAgain}
          </button>
        </main>
      </div>
    );
  }
  if (info === null || snapshot === null || sender === null) {
    return <div className="phone">{header}</div>;
  }

  if (snapshot.restored && snapshot.ghosts > 0) {
    const ghosts = snapshot.rows.filter((row) => row.state === "ghost");
    const accept = [...new Set(ghosts.map((row) => row.type).filter(Boolean))].join(",");
    return (
      <div className="phone">
        {header}
        <main className="phone-main">
          <h1>{words.restoredTitle}</h1>
          <p className="phone-text">{words.restoredGhosts(snapshot.ghosts)}</p>
          <Rows rows={ghosts} words={words} info={info} />
          <div className="phone-actions">
            <FilePicker
              label={words.chooseAgain}
              className="btn btn-primary phone-big"
              accept={accept || undefined}
              onFiles={(files) => sender.add(files)}
            />
            <button type="button" className="btn btn-ghost phone-big" onClick={() => sender.skipGhosts()}>
              {words.leaveThem}
            </button>
          </div>
        </main>
        {footer}
      </div>
    );
  }

  if (snapshot.total === 0) {
    return (
      <div className="phone">
        {header}
        <main className="phone-main phone-center">
          <span className="phone-icon" aria-hidden>
            <Upload size={30} strokeWidth={2} />
          </span>
          <h1>{words.title(info.computer)}</h1>
          <p className="phone-text">{words.intro}</p>
          <dl className="phone-places">
            <div>
              <dt>
                <ImageIcon size={16} strokeWidth={2} aria-hidden />
                {words.photosGoTo}
              </dt>
              <dd>{words.photosWhere(info.folder)}</dd>
            </div>
            <div>
              <dt>
                <Folder size={16} strokeWidth={2} aria-hidden />
                {words.filesGoTo}
              </dt>
              <dd>{info.filesFolder}</dd>
            </div>
          </dl>
          {needsPassword && (
            <form className="phone-password" onSubmit={onSubmit}>
              <label htmlFor="phone-password">{words.passwordFor(info.computer)}</label>
              <input
                id="phone-password"
                type="password"
                value={password}
                autoComplete="current-password"
                aria-invalid={passwordState === "wrong" || passwordState === "wait"}
                onChange={(event) => {
                  setPassword(event.target.value);
                  setPasswordState("idle");
                }}
              />
              <p className="phone-note" role={passwordState === "idle" || passwordState === "checking" ? undefined : "alert"}>
                {passwordState === "wrong"
                  ? words.wrongPassword
                  : passwordState === "wait"
                    ? words.tooManyAttempts
                    : words.askedOnce}
              </p>
            </form>
          )}
          <FilePicker
            label={words.choose}
            className="btn btn-primary phone-big"
            disabled={needsPassword && password.trim() === ""}
            beforeOpen={submitPassword}
            onFiles={(files) => sender.add(files)}
          />
          <p className="phone-note phone-note-center">{words.asTheyAre}</p>
        </main>
        {footer}
      </div>
    );
  }

  const finished = snapshot.done + snapshot.failed === snapshot.total;
  if (finished) {
    return (
      <div className="phone">
        {header}
        <main className="phone-main">
          <h1>{words.allSent(snapshot.done)}</h1>
          <p className="phone-text">{words.allSentDetail(info.computer, info.filesFolder)}</p>
          {snapshot.rows
            .filter((row) => row.state === "sent" && isHeld(row.name, info.held ?? []))
            .map((row) => (
              <p key={row.id} className="phone-held">
                <AppWindow size={16} strokeWidth={2} aria-hidden />
                <span>{words.heldNote(row.name, info.computer)}</span>
              </p>
            ))}
          {snapshot.failed > 0 && (
            <p className="phone-alert" role="alert">
              <CircleAlert size={16} strokeWidth={2} aria-hidden />
              {words.someFailed(snapshot.failed)}
            </p>
          )}
          <Rows rows={snapshot.rows} words={words} info={info} />
          <div className="phone-actions">
            {snapshot.failed > 0 && (
              <button type="button" className="btn btn-outline phone-big" onClick={() => sender.retryFailed()}>
                <RefreshCw size={20} strokeWidth={2} aria-hidden />
                {words.tryAgain}
              </button>
            )}
            <button type="button" className="btn btn-primary phone-big" onClick={() => sender.clear()}>
              {words.sendMore}
            </button>
          </div>
        </main>
      </div>
    );
  }

  const fraction = snapshot.bytesTotal > 0 ? snapshot.bytesDone / snapshot.bytesTotal : 0;
  return (
    <div className="phone">
      {header}
      <main className="phone-main">
        <h1>{words.sentOf(snapshot.done, snapshot.total)}</h1>
        <p className="phone-text">
          {words.bytesOf(snapshot.bytesDone, snapshot.bytesTotal)}
          {snapshot.secondsLeft !== null && !snapshot.stalled ? ` · ${words.timeLeft(snapshot.secondsLeft)}` : ""}
        </p>
        <div
          className="phone-progress"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(fraction * 100)}
          aria-label={words.sentOf(snapshot.done, snapshot.total)}
        >
          <span style={{ width: `${fraction * 100}%` }} />
        </div>
        {snapshot.stalled && (
          <p className="phone-alert" role="status">
            <WifiOff size={16} strokeWidth={2} aria-hidden />
            {words.waitingForPc(info.computer)}
          </p>
        )}
        <Rows rows={snapshot.rows} words={words} info={info} />
        <div className="phone-actions">
          <FilePicker label={words.chooseMore} className="btn btn-outline phone-big" onFiles={(files) => sender.add(files)} />
          {snapshot.failed > 0 && (
            <button type="button" className="btn btn-ghost phone-big" onClick={() => sender.retryFailed()}>
              {words.tryAgain}
            </button>
          )}
        </div>
      </main>
      {footer}
    </div>
  );
}
