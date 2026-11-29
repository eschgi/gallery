import { describe, expect, it } from "vitest";
import type { VideoInfo } from "../api/types";
import { decidePlayback, frameSeconds, playsAsItIs, stepSpeed } from "./playback";

const info = (patch: Partial<VideoInfo>): VideoInfo => ({
  durationMs: 42_000,
  width: 1920,
  height: 1080,
  frameRate: 29.97,
  videoCodec: "H.264",
  hdr: false,
  bitRate: 12_000_000,
  audioCodec: "AAC",
  audioChannels: 2,
  audioSampleRate: 48_000,
  mimeType: 'video/mp4; codecs="avc1.640028, mp4a.40.2"',
  convertible: true,
  audioConvertible: true,
  missing: null,
  ...patch,
});

// As WebView2 answers on a PC whose graphics card has no HEVC decoder.
const webView = (type: string) => type.includes("avc1") || type.includes("vp9") || type.includes("opus");

describe("playback", () => {
  it("plays what the WebView plays as it is", () => {
    expect(decidePlayback(info({}), true, false, false, webView)).toEqual({ kind: "direct" });
  });

  it("converts what Windows decodes but the WebView does not play", () => {
    const hevc = info({ videoCodec: "HEVC", mimeType: 'video/mp4; codecs="hvc1.2.4.L153.B0, mp4a.40.2"' });
    expect(decidePlayback(hevc, true, false, false, webView)).toEqual({ kind: "convert" });
    const avi = info({ videoCodec: "Motion JPEG", mimeType: null });
    expect(decidePlayback(avi, false, false, false, webView)).toEqual({ kind: "convert" });
  });

  it("says what Windows lacks when neither plays it", () => {
    const hevc = info({ mimeType: 'video/mp4; codecs="hvc1.2.4.L153.B0"', convertible: false, missing: "hevc" });
    expect(decidePlayback(hevc, true, false, false, webView)).toEqual({ kind: "unsupported", missing: "hevc" });
  });

  it("converts or gives up once playing as it is failed", () => {
    expect(decidePlayback(info({}), true, true, false, webView)).toEqual({ kind: "convert" });
    expect(decidePlayback(info({ convertible: false }), true, true, false, webView)).toEqual({
      kind: "unsupported",
      missing: null,
    });
  });

  it("waits for the facts, and without them tries a format the WebView shows", () => {
    expect(decidePlayback(null, true, false, false, webView)).toEqual({ kind: "loading" });
    expect(decidePlayback(null, true, false, true, webView)).toEqual({ kind: "direct" });
    expect(decidePlayback(null, false, false, true, webView)).toEqual({ kind: "unsupported", missing: null });
  });

  it("asks about Matroska by its codecs, which WebView2 plays without saying so", () => {
    expect(playsAsItIs('video/x-matroska; codecs="avc1.640029, mp4a.40.2"', webView)).toBe(true);
    expect(playsAsItIs('video/x-matroska; codecs="hvc1.1.6.L120.90"', webView)).toBe(false);
  });

  it("steps through the speeds and the frames", () => {
    expect(stepSpeed(1, 1)).toBe(1.25);
    expect(stepSpeed(1, -1)).toBe(0.75);
    expect(stepSpeed(2, 1)).toBe(2);
    expect(stepSpeed(0.25, -1)).toBe(0.25);
    expect(frameSeconds(info({ frameRate: 25 }))).toBeCloseTo(0.04);
    expect(frameSeconds(null)).toBeCloseTo(1 / 30);
  });
});
