// A video in the viewer: how it plays (the file as it is, a copy converted first, or not here), its element's state, and
// what its controls and keys do. Speed and repeat hold while the viewer is open; the volume is a setting.

import { useEffect, useLayoutEffect, useRef, useState, type RefObject, type SyntheticEvent } from "react";
import type { CommandError, ErrorCode, ItemDetails, VideoInfo } from "../api/types";
import { useBackend, useSettings } from "../state/app";
import { decidePlayback, frameSeconds, stepSpeed, webViewCanPlay, type Playback } from "./playback";

const REMAINING_KEY = "shoebox.viewer.timeLeft";

function readRemaining(): boolean {
  try {
    return localStorage.getItem(REMAINING_KEY) === "1";
  } catch {
    return false;
  }
}

function writeRemaining(remaining: boolean) {
  try {
    localStorage.setItem(REMAINING_KEY, remaining ? "1" : "0");
  } catch {
    // Kept for this window only.
  }
}

export interface VideoState {
  playing: boolean;
  /** Seconds. */
  time: number;
  duration: number;
  /** How far the file is read ahead, in seconds. */
  buffered: number;
}

const STOPPED: VideoState = { playing: false, time: 0, duration: 0, buffered: 0 };

type VideoEvent = SyntheticEvent<HTMLVideoElement>;

export interface VideoPlayer {
  ref: RefObject<HTMLVideoElement | null>;
  info: VideoInfo | null;
  playback: Playback;
  /** What the video element plays: null while the video is read or converted, or where it cannot play. */
  source: string | null;
  /** While it is converted: how far it came, 0 to 1. */
  progress: number | null;
  /** Converting it failed: why. */
  failure: ErrorCode | null;
  state: VideoState;
  /** 0 to 1. */
  volume: number;
  muted: boolean;
  rate: number;
  loop: boolean;
  /** The time shown is the time left. */
  remaining: boolean;
  togglePlay(): void;
  seek(seconds: number): void;
  seekBy(seconds: number): void;
  stepFrame(direction: 1 | -1): void;
  /** While a slider is dragged the volume changes alone; `keep` makes it the setting. */
  setVolume(volume: number, keep: boolean): void;
  toggleMute(): void;
  setRate(rate: number): void;
  changeRate(direction: 1 | -1): void;
  toggleLoop(): void;
  toggleRemaining(): void;
  /** The video element's events. */
  events: {
    onPlay(event: VideoEvent): void;
    onPause(event: VideoEvent): void;
    onEnded(event: VideoEvent): void;
    onTimeUpdate(event: VideoEvent): void;
    onLoadedMetadata(event: VideoEvent): void;
    onDurationChange(event: VideoEvent): void;
    onProgress(event: VideoEvent): void;
    onError(event: VideoEvent): void;
  };
}

function finite(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 0;
}

function bufferedEnd(element: HTMLVideoElement): number {
  const ranges = element.buffered;
  return ranges.length > 0 ? ranges.end(ranges.length - 1) : 0;
}

function codeOf(error: unknown): ErrorCode {
  return (error as Partial<CommandError> | null)?.code ?? "other";
}

export function useVideoPlayer(itemId: number, details: ItemDetails | null, isVideo: boolean): VideoPlayer {
  const backend = useBackend();
  const { settings, update } = useSettings();
  const ref = useRef<HTMLVideoElement>(null);

  // The facts of the videos shown while the viewer is open.
  const [facts, setFacts] = useState<ReadonlyMap<number, VideoInfo | "failed">>(() => new Map());
  const needsFacts = isVideo && !facts.has(itemId);
  useEffect(() => {
    if (!needsFacts) {
      return undefined;
    }
    let current = true;
    backend.videoInfo(itemId).then(
      (info) => {
        if (current) {
          setFacts((previous) => new Map(previous).set(itemId, info));
        }
      },
      () => {
        if (current) {
          setFacts((previous) => new Map(previous).set(itemId, "failed"));
        }
      },
    );
    return () => {
      current = false;
    };
  }, [backend, itemId, needsFacts]);
  const known = facts.get(itemId);
  const info = known && known !== "failed" ? known : null;

  // Videos the WebView failed to play as they are, those converted (where their copy is) and those that failed so.
  const [directFailed, setDirectFailed] = useState<ReadonlySet<number>>(() => new Set());
  const [prepared, setPrepared] = useState<ReadonlyMap<number, string>>(() => new Map());
  const [failures, setFailures] = useState<ReadonlyMap<number, ErrorCode>>(() => new Map());
  const [progress, setProgress] = useState<{ itemId: number; value: number } | null>(null);

  const playback: Playback =
    isVideo && details
      ? decidePlayback(info, details.viewable, directFailed.has(itemId), known === "failed", webViewCanPlay)
      : { kind: "loading" };
  const converting = playback.kind === "convert" && !prepared.has(itemId) && !failures.has(itemId);

  useEffect(() => {
    if (!converting) {
      return undefined;
    }
    let current = true;
    const ready = (path: string) => {
      setPrepared((previous) => new Map(previous).set(itemId, path));
      setProgress(null);
    };
    const failed = (code: ErrorCode) => {
      setFailures((previous) => new Map(previous).set(itemId, code));
      setProgress(null);
    };
    const stop = backend.onVideoProgress((preparation) => {
      if (!current || preparation.itemId !== itemId) {
        return;
      }
      if (preparation.state === "ready" && preparation.path) {
        ready(preparation.path);
      } else if (preparation.state === "failed") {
        failed(preparation.error ?? "other");
      } else {
        setProgress({ itemId, value: preparation.progress });
      }
    });
    backend.prepareVideo(itemId).then(
      (preparation) => {
        if (!current) {
          return;
        }
        if (preparation.state === "ready" && preparation.path) {
          ready(preparation.path);
        } else if (preparation.state === "failed") {
          failed(preparation.error ?? "other");
        } else {
          setProgress((previous) =>
            previous?.itemId === itemId ? previous : { itemId, value: preparation.progress },
          );
        }
      },
      (error: unknown) => {
        if (current) {
          failed(codeOf(error));
        }
      },
    );
    return () => {
      current = false;
      stop();
      // Moved on before it was ready: it stops. Once it is ready, there is nothing to stop.
      backend.cancelVideoPreparation(itemId).catch(() => undefined);
    };
  }, [backend, itemId, converting]);

  const convertedPath = prepared.get(itemId);
  const source =
    !isVideo || !details
      ? null
      : playback.kind === "direct"
        ? backend.originalUrl(details.path)
        : playback.kind === "convert" && convertedPath
          ? backend.originalUrl(convertedPath)
          : null;

  // Another item starts at its beginning.
  const [state, setState] = useState<VideoState>(STOPPED);
  const [shownId, setShownId] = useState(itemId);
  if (shownId !== itemId) {
    setShownId(itemId);
    setState(STOPPED);
  }

  const [rate, setRateState] = useState(1);
  const [loop, setLoop] = useState(false);
  const [remaining, setRemaining] = useState(readRemaining);
  const [draggedVolume, setDraggedVolume] = useState<number | null>(null);
  const volume = draggedVolume ?? settings.videoVolume / 100;
  const muted = settings.videoMuted;

  // The element follows the volume, the sound, the speed and repeat, a new one as soon as it is there.
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element || !source) {
      return;
    }
    element.volume = volume;
    element.muted = muted;
    element.defaultPlaybackRate = rate;
    element.playbackRate = rate;
    element.loop = loop;
  }, [volume, muted, rate, loop, source]);

  const duration = state.duration || (info?.durationMs ?? 0) / 1000;

  const seek = (seconds: number) => {
    const element = ref.current;
    if (!element) {
      return;
    }
    const end = finite(element.duration) || duration;
    const to = Math.min(end > 0 ? end : seconds, Math.max(0, seconds));
    element.currentTime = to;
    setState((previous) => ({ ...previous, time: to }));
  };

  return {
    ref,
    info,
    playback,
    source,
    progress: converting ? (progress?.itemId === itemId ? progress.value : 0) : null,
    failure: playback.kind === "convert" ? (failures.get(itemId) ?? null) : null,
    state: { ...state, duration },
    volume,
    muted,
    rate,
    loop,
    remaining,
    togglePlay: () => {
      const element = ref.current;
      if (!element) {
        return;
      }
      if (element.paused || element.ended) {
        void element.play().catch(() => undefined);
      } else {
        element.pause();
      }
    },
    seek,
    seekBy: (seconds) => seek((ref.current?.currentTime ?? 0) + seconds),
    stepFrame: (direction) => {
      const element = ref.current;
      if (!element) {
        return;
      }
      if (!element.paused) {
        element.pause();
      }
      seek(element.currentTime + direction * frameSeconds(info));
    },
    setVolume: (next, keep) => {
      const clamped = Math.min(1, Math.max(0, next));
      if (keep) {
        setDraggedVolume(null);
        update({ videoVolume: Math.round(clamped * 100), ...(clamped > 0 && muted ? { videoMuted: false } : {}) });
      } else {
        setDraggedVolume(clamped);
      }
    },
    toggleMute: () => update({ videoMuted: !muted }),
    setRate: (next) => setRateState(next),
    changeRate: (direction) => setRateState((current) => stepSpeed(current, direction)),
    toggleLoop: () => setLoop((current) => !current),
    toggleRemaining: () => {
      writeRemaining(!remaining);
      setRemaining(!remaining);
    },
    events: {
      onPlay: () => setState((previous) => ({ ...previous, playing: true })),
      onPause: () => setState((previous) => ({ ...previous, playing: false })),
      onEnded: () => setState((previous) => ({ ...previous, playing: false })),
      onTimeUpdate: (event) => {
        const element = event.currentTarget;
        setState((previous) => ({ ...previous, time: element.currentTime }));
      },
      onLoadedMetadata: (event) => {
        const element = event.currentTarget;
        element.volume = volume;
        element.muted = muted;
        element.defaultPlaybackRate = rate;
        element.playbackRate = rate;
        element.loop = loop;
        setState({
          playing: !element.paused,
          time: element.currentTime,
          duration: finite(element.duration),
          buffered: bufferedEnd(element),
        });
      },
      onDurationChange: (event) => {
        const element = event.currentTarget;
        setState((previous) => ({ ...previous, duration: finite(element.duration) }));
      },
      onProgress: (event) => {
        const element = event.currentTarget;
        setState((previous) => ({ ...previous, buffered: bufferedEnd(element) }));
      },
      onError: () => {
        if (playback.kind === "direct") {
          setDirectFailed((previous) => new Set(previous).add(itemId));
        } else if (playback.kind === "convert") {
          setFailures((previous) => new Map(previous).set(itemId, "decode"));
        }
      },
    },
  };
}
