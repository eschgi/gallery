// The viewer, always on black: the item as large as the window allows, the way back, its place in its day, the arrows,
// the day's items in a strip (a video's controls in its place) and the details beside it. In full screen the bars float
// over the item and fade away while the pointer rests; a slideshow starts from the item shown.

import {
  ArrowLeft,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  FolderOpen,
  ImageOff,
  Maximize,
  Minimize,
  MonitorPlay,
  PanelRight,
  Pause,
  Play,
  Trash,
  Volume2,
  VolumeX,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from "react";
import type { ItemDetails, TimelineEntry } from "../api/types";
import { useI18n } from "../i18n/i18n";
import { errorText, useBackend, useToast } from "../state/app";
import { useFullscreen, useIdle } from "../state/fullscreen";
import { AlbumPicker } from "../timeline/AlbumPicker";
import { entryAt, entryOf, kindOf, type TimelineModel } from "../timeline/model";
import { Details } from "./Details";
import "./viewer.css";

const STRIP_WINDOW = 60;
const NO_VIDEO = { playing: false, time: 0, duration: 0, muted: false } as const;
const MAX_ZOOM = 8;
const DETAILS_KEY = "gallery.viewer.details";

function readDetailsOpen(): boolean {
  try {
    return localStorage.getItem(DETAILS_KEY) !== "0";
  } catch {
    return true;
  }
}

function writeDetailsOpen(open: boolean) {
  try {
    localStorage.setItem(DETAILS_KEY, open ? "1" : "0");
  } catch {
    // Kept for this window only.
  }
}

function useElementSize(ref: RefObject<HTMLElement | null>) {
  const [size, setSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) {
      return undefined;
    }
    const measure = () => setSize({ width: element.clientWidth, height: element.clientHeight });
    measure();
    if (typeof ResizeObserver === "undefined") {
      return undefined;
    }
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);
  return size;
}

function isTyping(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.isContentEditable || target.tagName === "INPUT" || target.tagName === "TEXTAREA");
}

interface VideoState {
  playing: boolean;
  time: number;
  duration: number;
  muted: boolean;
}

function VideoControls({
  state,
  fullScreen,
  onTogglePlay,
  onSeek,
  onToggleMute,
  onFullScreen,
}: {
  state: VideoState;
  fullScreen: boolean;
  onTogglePlay(): void;
  /** To a place from 0 to 1. */
  onSeek(fraction: number): void;
  onToggleMute(): void;
  onFullScreen(): void;
}) {
  const { t, f } = useI18n();
  const track = useRef<HTMLDivElement>(null);
  const seeking = useRef(false);
  const fraction = state.duration > 0 ? Math.min(1, state.time / state.duration) : 0;
  const seek = (event: ReactPointerEvent<HTMLDivElement>) => {
    const area = track.current;
    if (area) {
      const rect = area.getBoundingClientRect();
      onSeek(Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width)));
    }
  };
  return (
    <div className="video-controls">
      <button
        type="button"
        className="viewer-icon"
        aria-label={state.playing ? t.pause : t.play}
        title={state.playing ? t.pause : t.play}
        onClick={onTogglePlay}
      >
        {state.playing ? <Pause size={20} strokeWidth={2} fill="currentColor" /> : <Play size={20} strokeWidth={2} fill="currentColor" />}
      </button>
      <span className="video-time">
        {f.duration(state.time * 1000)} / {f.duration(state.duration * 1000)}
      </span>
      <div
        className="video-track"
        ref={track}
        role="slider"
        tabIndex={0}
        aria-label={t.position}
        aria-valuemin={0}
        aria-valuemax={Math.round(state.duration)}
        aria-valuenow={Math.round(state.time)}
        aria-valuetext={f.duration(state.time * 1000)}
        onPointerDown={(event) => {
          seeking.current = true;
          event.currentTarget.setPointerCapture(event.pointerId);
          seek(event);
        }}
        onPointerMove={(event) => {
          if (seeking.current) {
            seek(event);
          }
        }}
        onPointerUp={(event) => {
          seeking.current = false;
          event.currentTarget.releasePointerCapture(event.pointerId);
        }}
      >
        <span className="video-fill" style={{ width: `${fraction * 100}%` }} />
        <span className="video-knob" style={{ left: `${fraction * 100}%` }} />
      </div>
      <button
        type="button"
        className="viewer-icon"
        aria-label={state.muted ? t.unmute : t.mute}
        title={state.muted ? t.unmute : t.mute}
        onClick={onToggleMute}
      >
        {state.muted ? <VolumeX size={20} strokeWidth={2} /> : <Volume2 size={20} strokeWidth={2} />}
      </button>
      <button
        type="button"
        className="viewer-icon"
        aria-label={fullScreen ? t.exitFullScreen : t.fullScreen}
        title={fullScreen ? t.exitFullScreen : t.fullScreen}
        onClick={onFullScreen}
      >
        {fullScreen ? <Minimize size={20} strokeWidth={2} /> : <Maximize size={20} strokeWidth={2} />}
      </button>
    </div>
  );
}

function Filmstrip({
  model,
  index,
  onPick,
}: {
  model: TimelineModel;
  index: number;
  onPick(id: number): void;
}) {
  const backend = useBackend();
  const { t, f } = useI18n();
  const strip = useRef<HTMLDivElement>(null);
  // A thumbnail that no decoder could make: a quiet mark in its place, never a broken image.
  const [failed, setFailed] = useState<ReadonlySet<number>>(() => new Set());
  const group = model.groupOf[index] ?? 0;
  const grouped = model.timeline.grouped;
  const groupFirst = grouped ? model.groupStart[group]! : 0;
  const groupEnd = grouped ? groupFirst + model.groupIds[group]!.length : model.order.length;
  const first = Math.max(groupFirst, Math.min(index - STRIP_WINDOW / 2, groupEnd - STRIP_WINDOW));
  const last = Math.min(groupEnd, first + STRIP_WINDOW);
  const day = model.timeline.groups[group]?.day ?? null;

  useEffect(() => {
    strip.current
      ?.querySelector<HTMLElement>(`[data-position="${index}"]`)
      ?.scrollIntoView?.({ inline: "center", block: "nearest", behavior: "smooth" });
  }, [index]);

  const thumbnails: TimelineEntry[] = [];
  for (let at = first; at < last; at += 1) {
    const entry = entryAt(model, at);
    if (entry) {
      thumbnails.push(entry);
    }
  }
  return (
    <div className="filmstrip" ref={strip}>
      {thumbnails.map((entry, offset) => (
        <button
          key={entry[0]}
          type="button"
          className="filmstrip-item"
          aria-current={first + offset === index}
          data-position={first + offset}
          aria-label={t.itemLabel(kindOf(entry), day ? f.day(day) : null, f.minuteOfDay(entry[4]))}
          onClick={() => onPick(entry[0])}
        >
          {failed.has(entry[0]) ? (
            <ImageOff className="filmstrip-missing" size={16} strokeWidth={1.75} aria-hidden />
          ) : (
            <img
              src={backend.thumbnailUrl(entry[0], entry[5], "grid")}
              alt=""
              decoding="async"
              draggable={false}
              onError={() => setFailed((previous) => new Set(previous).add(entry[0]))}
            />
          )}
        </button>
      ))}
    </div>
  );
}

export function Viewer({
  model,
  itemId,
  backLabel,
  onNavigate,
  onClose,
  onRecycle,
  onAdded,
  onSlideshow,
}: {
  model: TimelineModel;
  itemId: number;
  backLabel: string;
  onNavigate(id: number): void;
  onClose(): void;
  onRecycle(ids: number[]): void;
  onAdded(): void;
  /** Plays the items as a slideshow from this one. */
  onSlideshow(id: number): void;
}) {
  const backend = useBackend();
  const { t, f } = useI18n();
  const toast = useToast();
  const index = model.position.get(itemId) ?? 0;
  const entry = entryOf(model, itemId);
  const aspect = entry ? entry[1] / 1000 : 1.5;
  const kind = entry ? kindOf(entry) : "photo";
  const group = model.groupOf[index] ?? 0;
  const day = model.timeline.groups[group]?.day ?? null;
  const groupIds = model.groupIds[group] ?? [];
  const placeInDay = model.timeline.grouped ? index - (model.groupStart[group] ?? 0) + 1 : index + 1;
  const countInDay = model.timeline.grouped ? groupIds.length : model.order.length;

  const [showDetails, setShowDetails] = useState(readDetailsOpen);
  const [known, setKnown] = useState<ReadonlyMap<number, ItemDetails>>(() => new Map());
  const knownRef = useRef(known);
  useLayoutEffect(() => {
    knownRef.current = known;
  });
  const [failedId, setFailedId] = useState<number | null>(null);
  const details = known.get(itemId) ?? null;
  const failed = failedId === itemId;
  const [originalLoaded, setOriginalLoaded] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const { fullscreen, setFullscreen } = useFullscreen();
  const idle = useIdle(fullscreen);
  const video = useRef<HTMLVideoElement>(null);
  const [videoState, setVideoState] = useState<VideoState>(NO_VIDEO);

  // Another item starts unzoomed, and a video at its start.
  const [shownId, setShownId] = useState(itemId);
  if (shownId !== itemId) {
    setShownId(itemId);
    setOriginalLoaded(false);
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setVideoState(NO_VIDEO);
  }
  const fit = useRef<HTMLDivElement>(null);
  const size = useElementSize(fit);
  const dragging = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null);

  const fetchDetails = useCallback(
    (id: number): Promise<ItemDetails> =>
      backend.itemDetails(id).then((value) => {
        setKnown((previous) => new Map(previous).set(id, value));
        return value;
      }),
    [backend],
  );
  const load = useCallback(
    (id: number): Promise<ItemDetails> => {
      const cached = knownRef.current.get(id);
      return cached ? Promise.resolve(cached) : fetchDetails(id);
    },
    [fetchDetails],
  );
  /** After the item joined an album, its details list it. */
  const refreshDetails = useCallback(() => {
    fetchDetails(itemId).catch(() => undefined);
  }, [fetchDetails, itemId]);

  // The item's details, and the neighbours' originals fetched ahead.
  useEffect(() => {
    let current = true;
    load(itemId).catch(() => {
      if (current) {
        setFailedId(itemId);
      }
    });
    for (const neighbour of [model.order[index + 1], model.order[index - 1]]) {
      if (neighbour !== undefined) {
        load(neighbour).then(
          (value) => {
            if (value.viewable && value.kind === "photo") {
              const image = new Image();
              image.src = backend.originalUrl(value.path);
            }
          },
          () => undefined,
        );
      }
    }
    return () => {
      current = false;
    };
  }, [itemId, index, model, load, backend]);

  const go = (to: number) => {
    const id = model.order[Math.min(model.order.length - 1, Math.max(0, to))];
    if (id !== undefined && id !== itemId) {
      onNavigate(id);
    }
  };

  const toggleDetails = () => {
    writeDetailsOpen(!showDetails);
    setShowDetails(!showDetails);
  };

  const zoomBy = (factor: number) => {
    const next = Math.min(MAX_ZOOM, Math.max(1, zoom * factor));
    setZoom(next);
    if (next === 1) {
      setPan({ x: 0, y: 0 });
    }
  };

  const togglePlay = () => {
    const element = video.current;
    if (element) {
      if (element.paused) {
        void element.play().catch(() => undefined);
      } else {
        element.pause();
      }
    }
  };

  const toggleFullScreen = () => setFullscreen(!fullscreen);

  // The viewer's keys: ← → Home End, Esc, I, Delete, Space and the zoom.
  const onKey = useEffectEvent((event: KeyboardEvent) => {
    if (isTyping(event.target) || document.querySelector(".dialog-backdrop")) {
      return;
    }
    const ctrl = event.ctrlKey || event.metaKey;
    if (event.key === "ArrowRight") {
      go(index + 1);
    } else if (event.key === "ArrowLeft") {
      go(index - 1);
    } else if (event.key === "Home") {
      go(0);
    } else if (event.key === "End") {
      go(model.order.length - 1);
    } else if (event.key === "Escape") {
      // In full screen Esc leaves it first (state/fullscreen.tsx) and never gets here.
      onClose();
    } else if (!ctrl && (event.key === "i" || event.key === "I")) {
      toggleDetails();
    } else if (event.key === "Delete") {
      onRecycle([itemId]);
    } else if (event.key === " " && video.current) {
      togglePlay();
    } else if (ctrl && (event.key === "+" || event.key === "=")) {
      zoomBy(1.25);
    } else if (ctrl && event.key === "-") {
      zoomBy(0.8);
    } else if (ctrl && event.key === "0") {
      setZoom(1);
      setPan({ x: 0, y: 0 });
    } else {
      return;
    }
    event.preventDefault();
  });
  const onWheel = useEffectEvent((event: WheelEvent) => {
    if (event.ctrlKey) {
      event.preventDefault();
      zoomBy(event.deltaY < 0 ? 1.15 : 1 / 1.15);
    }
  });
  useEffect(() => {
    const key = (event: KeyboardEvent) => onKey(event);
    const wheel = (event: WheelEvent) => onWheel(event);
    window.addEventListener("keydown", key);
    window.addEventListener("wheel", wheel, { passive: false });
    return () => {
      window.removeEventListener("keydown", key);
      window.removeEventListener("wheel", wheel);
    };
  }, []);

  // The item as large as the stage allows, in its own aspect.
  const fitWidth = size.width > 0 ? Math.min(size.width, size.height * aspect) : 0;
  const fitHeight = fitWidth / aspect;
  const preview = entry ? backend.thumbnailUrl(itemId, entry[5], "preview") : "";
  const original = details?.viewable ? backend.originalUrl(details.path) : null;
  const playable = kind === "video" && details?.viewable === true;
  const dateLine = [
    details ? f.fullDate(details.takenLocal) : day ? f.capitalize(f.day(day)) : null,
    details ? f.time(details.takenLocal) : entry ? f.minuteOfDay(entry[4]) : null,
    t.positionOf(placeInDay, countInDay),
  ]
    .filter(Boolean)
    .join(" · ");

  const failAction = (error: unknown) => toast.show({ message: errorText(t, error), tone: "error" });

  return (
    <div
      className="viewer"
      role="dialog"
      aria-modal="true"
      aria-label={details?.fileName ?? t.details}
      data-fullscreen={fullscreen || undefined}
      data-idle={idle || undefined}
    >
      <header className="viewer-bar">
        <button type="button" className="viewer-icon" aria-label={backLabel} title={backLabel} onClick={onClose}>
          <ArrowLeft size={20} strokeWidth={2} aria-hidden />
        </button>
        <div className="viewer-title">
          <div className="viewer-name">{details?.fileName ?? " "}</div>
          <div className="viewer-meta">{dateLine}</div>
        </div>
        <div className="viewer-actions">
          <AlbumPicker
            itemIds={[itemId]}
            suggestedName={day ? f.dateLong(day) : t.untitledAlbum}
            onAdded={() => {
              refreshDetails();
              onAdded();
            }}
            trigger={(open, toggle) => (
              <button type="button" className="viewer-button" aria-expanded={open} onClick={toggle}>
                {t.addToAlbum}
                <ChevronDown size={16} strokeWidth={2} aria-hidden />
              </button>
            )}
          />
          <button
            type="button"
            className="viewer-icon"
            aria-label={t.slideshow}
            title={t.slideshow}
            onClick={() => onSlideshow(itemId)}
          >
            <MonitorPlay size={20} strokeWidth={2} aria-hidden />
          </button>
          <button
            type="button"
            className="viewer-icon"
            aria-label={t.showInExplorer}
            title={t.showInExplorer}
            onClick={() => void backend.revealInExplorer(itemId).catch(failAction)}
          >
            <FolderOpen size={20} strokeWidth={2} aria-hidden />
          </button>
          <button
            type="button"
            className="viewer-icon"
            aria-label={t.openInDefaultApp}
            title={t.openInDefaultApp}
            onClick={() => void backend.openInDefaultApp(itemId).catch(failAction)}
          >
            <ExternalLink size={20} strokeWidth={2} aria-hidden />
          </button>
          <button
            type="button"
            className="viewer-icon"
            aria-label={t.moveToRecycleBin}
            title={t.moveToRecycleBin}
            onClick={() => onRecycle([itemId])}
          >
            <Trash size={20} strokeWidth={2} aria-hidden />
          </button>
          <button
            type="button"
            className="viewer-icon"
            aria-pressed={fullscreen}
            aria-label={fullscreen ? t.exitFullScreen : t.fullScreen}
            title={fullscreen ? t.exitFullScreen : t.fullScreen}
            onClick={toggleFullScreen}
          >
            {fullscreen ? <Minimize size={20} strokeWidth={2} aria-hidden /> : <Maximize size={20} strokeWidth={2} aria-hidden />}
          </button>
          <button
            type="button"
            className="viewer-icon"
            aria-pressed={showDetails}
            aria-label={showDetails ? t.hideDetails : t.details}
            title={showDetails ? t.hideDetails : t.details}
            onClick={toggleDetails}
          >
            <PanelRight size={20} strokeWidth={2} aria-hidden />
          </button>
        </div>
      </header>

      <div className="viewer-main">
        <div className="viewer-column">
          <div
            className="viewer-stage"
            data-zoomed={zoom > 1 || undefined}
            onDoubleClick={() => {
              if (kind === "photo") {
                if (zoom > 1) {
                  setZoom(1);
                  setPan({ x: 0, y: 0 });
                } else {
                  setZoom(2.5);
                }
              }
            }}
            onPointerDown={(event) => {
              if (zoom > 1) {
                dragging.current = { x: event.clientX, y: event.clientY, panX: pan.x, panY: pan.y };
                event.currentTarget.setPointerCapture(event.pointerId);
              }
            }}
            onPointerMove={(event) => {
              const start = dragging.current;
              if (start) {
                setPan({ x: start.panX + (event.clientX - start.x) / zoom, y: start.panY + (event.clientY - start.y) / zoom });
              }
            }}
            onPointerUp={() => {
              dragging.current = null;
            }}
          >
            <div className="viewer-fit" ref={fit}>
            {fitWidth > 0 && (
              <div
                className="viewer-media"
                style={{
                  width: fitWidth,
                  height: fitHeight,
                  transform: `scale(${zoom}) translate(${pan.x}px, ${pan.y}px)`,
                }}
              >
                {preview && !playable && <img className="viewer-preview" src={preview} alt="" draggable={false} />}
                {original && kind === "photo" && (
                  <img
                    key={original}
                    className="viewer-original"
                    data-loaded={originalLoaded || undefined}
                    src={original}
                    alt={details?.fileName ?? ""}
                    draggable={false}
                    onLoad={() => setOriginalLoaded(true)}
                  />
                )}
                {playable && original && (
                  <video
                    key={original}
                    ref={video}
                    className="viewer-video"
                    src={original}
                    poster={preview}
                    preload="metadata"
                    playsInline
                    onClick={() => {
                      const element = video.current;
                      if (element) {
                        if (element.paused) {
                          void element.play().catch(() => undefined);
                        } else {
                          element.pause();
                        }
                      }
                    }}
                    onPlay={() => setVideoState((state) => ({ ...state, playing: true }))}
                    onPause={() => setVideoState((state) => ({ ...state, playing: false }))}
                    onTimeUpdate={(event) => {
                      const element = event.currentTarget;
                      setVideoState((state) => ({ ...state, time: element.currentTime }));
                    }}
                    onLoadedMetadata={(event) => {
                      const element = event.currentTarget;
                      setVideoState({
                        playing: !element.paused,
                        time: element.currentTime,
                        duration: Number.isFinite(element.duration) ? element.duration : 0,
                        muted: element.muted,
                      });
                    }}
                    onVolumeChange={(event) => {
                      const element = event.currentTarget;
                      setVideoState((state) => ({ ...state, muted: element.muted }));
                    }}
                  />
                )}
                {playable && !videoState.playing && (
                  <button
                    type="button"
                    className="viewer-play"
                    aria-label={t.play}
                    onClick={() => void video.current?.play().catch(() => undefined)}
                  >
                    <Play size={34} strokeWidth={2} fill="currentColor" aria-hidden />
                  </button>
                )}
                {kind === "video" && details && !details.viewable && (
                  <div className="viewer-cannot-play">
                    <p>{t.cannotPlay}</p>
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => void backend.openInDefaultApp(itemId).catch(failAction)}
                    >
                      {t.openInDefaultApp}
                    </button>
                  </div>
                )}
              </div>
            )}
            </div>
            {index > 0 && (
              <button type="button" className="viewer-arrow viewer-arrow-previous" aria-label={t.previous} title={t.previous} onClick={() => go(index - 1)}>
                <ChevronLeft size={26} strokeWidth={2} aria-hidden />
              </button>
            )}
            {index < model.order.length - 1 && (
              <button type="button" className="viewer-arrow viewer-arrow-next" aria-label={t.next} title={t.next} onClick={() => go(index + 1)}>
                <ChevronRight size={26} strokeWidth={2} aria-hidden />
              </button>
            )}
          </div>
          <div className="viewer-bottom">
            {playable ? (
              <VideoControls
                state={videoState}
                fullScreen={fullscreen}
                onTogglePlay={togglePlay}
                onSeek={(fraction) => {
                  const element = video.current;
                  if (element && videoState.duration > 0) {
                    element.currentTime = fraction * videoState.duration;
                  }
                }}
                onToggleMute={() => {
                  const element = video.current;
                  if (element) {
                    element.muted = !element.muted;
                  }
                }}
                onFullScreen={toggleFullScreen}
              />
            ) : (
              <Filmstrip model={model} index={index} onPick={onNavigate} />
            )}
          </div>
        </div>
        {showDetails && (
          <Details
            details={details}
            failed={failed}
            onHide={toggleDetails}
            onAdded={() => {
              refreshDetails();
              onAdded();
            }}
          />
        )}
      </div>
    </div>
  );
}
