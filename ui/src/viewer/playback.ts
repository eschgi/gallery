// How the viewer plays a video: the file as it is, where the WebView plays it; a copy Windows converts, where it does
// not but Windows decodes it; or not at all, with what Windows lacks. The core tells the file's type with its codecs;
// only the WebView knows what it plays (HEVC, for one, only where the graphics card decodes it).

import type { MissingCodec, VideoInfo } from "../api/types";

export type Playback =
  | { kind: "loading" }
  | { kind: "direct" }
  | { kind: "convert" }
  | { kind: "unsupported"; missing: MissingCodec | null };

/** The speeds the viewer offers, slowest first. */
export const SPEEDS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2] as const;

/** The speed one step slower or faster, within SPEEDS. */
export function stepSpeed(rate: number, direction: 1 | -1): number {
  const index = SPEEDS.findIndex((speed) => speed >= rate - 0.001);
  const at = index === -1 ? SPEEDS.length - 1 : index;
  return SPEEDS[Math.min(SPEEDS.length - 1, Math.max(0, at + direction))]!;
}

/**
 * Whether the WebView says it may play the type: Matroska too, which WebView2 plays through its demuxer without
 * saying so, by its codecs in an MP4 or a WebM file.
 */
export function playsAsItIs(mimeType: string, canPlay: (type: string) => boolean): boolean {
  if (canPlay(mimeType)) {
    return true;
  }
  const matroska = /^video\/x-matroska(;.*)?$/.exec(mimeType);
  if (matroska) {
    const codecs = matroska[1] ?? "";
    return canPlay(`video/mp4${codecs}`) || canPlay(`video/webm${codecs}`);
  }
  return false;
}

/**
 * The way to play a video, from its facts (null while they are read, or when they could not be), whether the WebView
 * shows the file itself by its format, and whether playing it as it is failed already.
 */
export function decidePlayback(
  info: VideoInfo | null,
  viewable: boolean,
  failed: boolean,
  infoFailed: boolean,
  canPlay: (type: string) => boolean,
): Playback {
  if (failed) {
    return info?.convertible ? { kind: "convert" } : { kind: "unsupported", missing: info?.missing ?? null };
  }
  if (!info) {
    if (infoFailed) {
      return viewable ? { kind: "direct" } : { kind: "unsupported", missing: null };
    }
    return { kind: "loading" };
  }
  if (info.mimeType && playsAsItIs(info.mimeType, canPlay)) {
    return { kind: "direct" };
  }
  if (info.convertible) {
    return { kind: "convert" };
  }
  return { kind: "unsupported", missing: info.missing };
}

let probe: HTMLVideoElement | null = null;

/** Asks the WebView whether it may play the type. */
export function webViewCanPlay(type: string): boolean {
  probe ??= document.createElement("video");
  return probe.canPlayType(type) !== "";
}

/** The frames' length, for stepping one frame: by the video's rate, else 30 a second. */
export function frameSeconds(info: VideoInfo | null): number {
  const rate = info?.frameRate;
  return rate && rate > 0 ? 1 / rate : 1 / 30;
}
