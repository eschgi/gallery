// The viewer's video: the picture, or what stands in for it while Windows converts it or when it cannot play, and the
// controls below it: back and forward 10 seconds, the time or the time left, the speed, repeat, a frame saved as a
// photo, the volume, the keys and full screen, with a frame shown above the track while the pointer is on it.

import {
  Camera,
  Check,
  ExternalLink,
  Keyboard,
  Maximize,
  Minimize,
  Pause,
  Play,
  Repeat,
  Settings as SettingsIcon,
  ShoppingBag,
  VideoOff,
  Volume1,
  Volume2,
  VolumeX,
} from "lucide-react";
import { useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import type { ItemDetails, MissingCodec } from "../api/types";
import { Popover } from "../components/Popover";
import { useI18n } from "../i18n/i18n";
import { SPEEDS } from "./playback";
import type { VideoPlayer } from "./useVideoPlayer";

const clamp = (value: number) => Math.min(1, Math.max(0, value));

/** Where the pointer is along an element, 0 to 1. */
function along(event: ReactPointerEvent<HTMLElement>): number {
  const rect = event.currentTarget.getBoundingClientRect();
  return rect.width > 0 ? clamp((event.clientX - rect.left) / rect.width) : 0;
}

function SkipIcon({ forward }: { forward: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={22}
      height={22}
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      {forward ? (
        <>
          <path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8" />
          <path d="M21 3v5h-5" />
        </>
      ) : (
        <>
          <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
          <path d="M3 3v5h5" />
        </>
      )}
      <text
        x={forward ? 11.5 : 12.5}
        y={15.4}
        textAnchor="middle"
        fontSize={7.5}
        fontWeight={700}
        fill="currentColor"
        stroke="none"
      >
        10
      </text>
    </svg>
  );
}

/** What the media box shows of a video: the video, or its preview with the state of converting it or why not. */
export function VideoSurface({
  player,
  details,
  preview,
  onOpenDefault,
  onOpenCodecPage,
}: {
  player: VideoPlayer;
  details: ItemDetails | null;
  preview: string;
  onOpenDefault(): void;
  onOpenCodecPage(codec: MissingCodec): void;
}) {
  const { t, f } = useI18n();
  const { playback, source, info } = player;
  const progress = player.progress ?? 0;
  return (
    <>
      {source ? (
        <video
          key={source}
          ref={player.ref}
          className="viewer-video"
          src={source}
          poster={preview || undefined}
          preload="metadata"
          playsInline
          onClick={player.togglePlay}
          {...player.events}
        />
      ) : (
        preview && <img className="viewer-preview" data-dimmed={playback.kind !== "loading" || undefined} src={preview} alt="" draggable={false} />
      )}
      {source && !player.state.playing && (
        <button type="button" className="viewer-play" aria-label={t.play} onClick={player.togglePlay}>
          <Play size={34} strokeWidth={2} fill="currentColor" aria-hidden />
        </button>
      )}
      {playback.kind === "convert" && !source && !player.failure && (
        <div className="video-panel" role="status">
          <div className="video-panel-heading">
            <span>{t.preparing}</span>
            <span className="video-panel-percent">{f.percent(progress)}</span>
          </div>
          <div
            className="video-progress"
            role="progressbar"
            aria-label={t.preparing}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(progress * 100)}
          >
            <span style={{ width: `${progress * 100}%` }} />
          </div>
          <p>{t.preparingWhat(info?.videoCodec ?? null, details?.format ?? "")}</p>
          {info && !info.audioConvertible && info.audioCodec && <p>{t.preparingSilent(info.audioCodec)}</p>}
          <button type="button" className="video-panel-link" onClick={onOpenDefault}>
            {t.openInDefaultApp}
          </button>
        </div>
      )}
      {playback.kind === "convert" && !source && player.failure && (
        <div className="video-unsupported" role="alert">
          <VideoOff size={40} strokeWidth={1.6} aria-hidden />
          <h2>{t.prepareFailed}</h2>
          <div className="video-unsupported-actions">
            <button type="button" className="btn btn-primary" onClick={onOpenDefault}>
              <ExternalLink size={16} strokeWidth={2} aria-hidden />
              {t.openInDefaultApp}
            </button>
          </div>
        </div>
      )}
      {playback.kind === "unsupported" && (
        <div className="video-unsupported">
          <VideoOff size={40} strokeWidth={1.6} aria-hidden />
          <h2>{playback.missing ? t.windowsCannotPlay : t.cannotPlayTitle}</h2>
          {playback.missing && <p>{t.missingCodec[playback.missing]}</p>}
          <div className="video-unsupported-actions">
            {playback.missing && (
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => playback.missing && onOpenCodecPage(playback.missing)}
              >
                {playback.missing === "mediaFeaturePack" ? (
                  <SettingsIcon size={16} strokeWidth={2} aria-hidden />
                ) : (
                  <ShoppingBag size={16} strokeWidth={2} aria-hidden />
                )}
                {t.getCodec[playback.missing]}
              </button>
            )}
            <button
              type="button"
              className={playback.missing ? "viewer-button" : "btn btn-primary"}
              onClick={onOpenDefault}
            >
              <ExternalLink size={16} strokeWidth={2} aria-hidden />
              {t.openInDefaultApp}
            </button>
          </div>
        </div>
      )}
    </>
  );
}

/** The track: what is played, what is read ahead, and a frame of where the pointer is. */
function SeekTrack({ player }: { player: VideoPlayer }) {
  const { t, f } = useI18n();
  const preview = useRef<HTMLVideoElement>(null);
  const dragging = useRef(false);
  const pending = useRef<number | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  const { time, duration, buffered } = player.state;
  const played = duration > 0 ? clamp(time / duration) : 0;
  const read = duration > 0 ? clamp(buffered / duration) : 0;
  const show = (where: number) => {
    setHover(where);
    const element = preview.current;
    if (!element || duration <= 0) {
      return;
    }
    if (element.seeking) {
      pending.current = where * duration;
    } else {
      element.currentTime = where * duration;
    }
  };
  return (
    <div
      className="video-track"
      role="slider"
      tabIndex={0}
      aria-label={t.position}
      aria-valuemin={0}
      aria-valuemax={Math.round(duration)}
      aria-valuenow={Math.round(time)}
      aria-valuetext={f.duration(time * 1000)}
      onPointerDown={(event) => {
        dragging.current = true;
        event.currentTarget.setPointerCapture?.(event.pointerId);
        player.seek(along(event) * duration);
      }}
      onPointerMove={(event) => {
        const where = along(event);
        if (dragging.current) {
          player.seek(where * duration);
        }
        show(where);
      }}
      onPointerUp={(event) => {
        dragging.current = false;
        event.currentTarget.releasePointerCapture?.(event.pointerId);
      }}
      onPointerLeave={() => {
        if (!dragging.current) {
          setHover(null);
        }
      }}
      onKeyDown={(event) => {
        // On the track, the arrows move the video, not to another item.
        const steps: Record<string, number> = { ArrowLeft: -5, ArrowRight: 5, PageDown: -duration / 10, PageUp: duration / 10 };
        const step = steps[event.key];
        if (step !== undefined) {
          player.seekBy(step);
        } else if (event.key === "Home") {
          player.seek(0);
        } else if (event.key === "End") {
          player.seek(duration);
        } else {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
      }}
    >
      <span className="video-buffered" style={{ width: `${read * 100}%` }} />
      <span className="video-fill" style={{ width: `${played * 100}%` }} />
      <span className="video-knob" style={{ left: `${played * 100}%` }} />
      {player.source && (
        <span className="video-hover" data-shown={hover !== null || undefined} style={{ left: `${(hover ?? 0) * 100}%` }} aria-hidden>
          <video
            ref={preview}
            className="video-hover-frame"
            src={player.source}
            muted
            preload="metadata"
            playsInline
            onSeeked={(event) => {
              const next = pending.current;
              if (next !== null) {
                pending.current = null;
                event.currentTarget.currentTime = next;
              }
            }}
          />
          <span className="video-hover-time">{f.duration((hover ?? 0) * duration * 1000)}</span>
        </span>
      )}
    </div>
  );
}

function VolumeSlider({ player }: { player: VideoPlayer }) {
  const { t } = useI18n();
  const dragging = useRef(false);
  const shown = player.muted ? 0 : player.volume;
  return (
    <div
      className="video-volume-slider"
      role="slider"
      tabIndex={0}
      aria-label={t.volume}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(shown * 100)}
      onPointerDown={(event) => {
        dragging.current = true;
        event.currentTarget.setPointerCapture?.(event.pointerId);
        player.setVolume(along(event), false);
      }}
      onPointerMove={(event) => {
        if (dragging.current) {
          player.setVolume(along(event), false);
        }
      }}
      onPointerUp={(event) => {
        if (dragging.current) {
          dragging.current = false;
          event.currentTarget.releasePointerCapture?.(event.pointerId);
          player.setVolume(along(event), true);
        }
      }}
      onKeyDown={(event) => {
        const steps: Record<string, number> = { ArrowRight: 0.05, ArrowUp: 0.05, ArrowLeft: -0.05, ArrowDown: -0.05 };
        const step = steps[event.key];
        if (step === undefined) {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        player.setVolume(shown + step, true);
      }}
    >
      <span className="video-volume-fill" style={{ width: `${shown * 100}%` }} />
      <span className="video-volume-knob" style={{ left: `${shown * 100}%` }} />
    </div>
  );
}

/** The keys the viewer answers while a video plays. */
export function KeysList() {
  const { t } = useI18n();
  const rows: [string[], string][] = [
    [[t.keyNames.space, "K"], t.keys.playPause],
    [[`${t.keyNames.shift} ←`, `${t.keyNames.shift} →`], t.keys.seekShort],
    [["J", "L"], t.keys.seekLong],
    [[",", "."], t.keys.frame],
    [["↑", "↓"], t.keys.volume],
    [["M"], t.keys.mute],
    [["<", ">"], t.keys.speed],
    [["R"], t.keys.repeat],
    [["←", "→"], t.keys.previousNext],
    [["F"], t.keys.fullScreen],
    [[t.keyNames.esc], t.keys.exitFullScreen],
    [["?"], t.keys.shortcuts],
  ];
  return (
    <div className="keys">
      <div className="menu-title">{t.keyboardShortcuts}</div>
      <dl className="keys-list">
        {rows.map(([keys, what]) => (
          <div key={what} className="keys-row">
            <dt>
              {keys.map((key) => (
                <kbd key={key}>{key}</kbd>
              ))}
            </dt>
            <dd>{what}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

export function VideoControls({
  player,
  fullscreen,
  keysOpen,
  onKeysOpen,
  onFullScreen,
  onSaveFrame,
}: {
  player: VideoPlayer;
  fullscreen: boolean;
  keysOpen: boolean;
  onKeysOpen(open: boolean): void;
  onFullScreen(): void;
  onSaveFrame(): void;
}) {
  const { t, f } = useI18n();
  const [speedOpen, setSpeedOpen] = useState(false);
  const { state } = player;
  const time = player.remaining
    ? `−${f.duration(Math.max(0, state.duration - state.time) * 1000)}`
    : `${f.duration(state.time * 1000)} / ${f.duration(state.duration * 1000)}`;
  const playLabel = state.playing ? t.pause : t.play;
  const muteLabel = player.muted ? t.unmute : t.mute;
  const VolumeIcon = player.muted || player.volume === 0 ? VolumeX : player.volume < 0.5 ? Volume1 : Volume2;
  return (
    <div className="video-controls">
      <SeekTrack player={player} />
      <div className="video-buttons">
        <button
          type="button"
          className="viewer-icon"
          aria-label={t.back10}
          title={`${t.back10} (J)`}
          onClick={() => player.seekBy(-10)}
        >
          <SkipIcon forward={false} />
        </button>
        <button
          type="button"
          className="viewer-icon video-play-pause"
          aria-label={playLabel}
          title={`${playLabel} (${t.keyNames.space})`}
          onClick={player.togglePlay}
        >
          {state.playing ? (
            <Pause size={22} strokeWidth={2} fill="currentColor" aria-hidden />
          ) : (
            <Play size={22} strokeWidth={2} fill="currentColor" aria-hidden />
          )}
        </button>
        <button
          type="button"
          className="viewer-icon"
          aria-label={t.forward10}
          title={`${t.forward10} (L)`}
          onClick={() => player.seekBy(10)}
        >
          <SkipIcon forward />
        </button>
        <button
          type="button"
          className="video-time"
          aria-label={player.remaining ? t.showTimePlayed : t.showTimeLeft}
          title={player.remaining ? t.showTimePlayed : t.showTimeLeft}
          onClick={player.toggleRemaining}
        >
          {time}
        </button>
        <span className="video-spacer" />
        <Popover
          open={speedOpen}
          onClose={() => setSpeedOpen(false)}
          side="above"
          label={t.speed}
          className="video-menu"
          trigger={
            <button
              type="button"
              className="viewer-icon video-speed"
              aria-label={t.speed}
              aria-expanded={speedOpen}
              title={`${t.speed} (< >)`}
              onClick={() => setSpeedOpen(!speedOpen)}
            >
              {t.speedValue(player.rate)}
            </button>
          }
        >
          <div className="menu-title">{t.speed}</div>
          {SPEEDS.map((speed) => (
            <button
              key={speed}
              type="button"
              role="menuitemradio"
              aria-checked={speed === player.rate}
              className="menu-item"
              onClick={() => {
                player.setRate(speed);
                setSpeedOpen(false);
              }}
            >
              <span className="menu-check">{speed === player.rate && <Check size={16} strokeWidth={2.5} aria-hidden />}</span>
              <span className="menu-label">{speed === 1 ? t.speedNormal : t.speedValue(speed)}</span>
            </button>
          ))}
        </Popover>
        <button
          type="button"
          className="viewer-icon"
          aria-pressed={player.loop}
          aria-label={t.repeat}
          title={`${t.repeat} (R)`}
          onClick={player.toggleLoop}
        >
          <Repeat size={19} strokeWidth={2} aria-hidden />
        </button>
        <button type="button" className="viewer-icon" aria-label={t.saveFrame} title={t.saveFrame} onClick={onSaveFrame}>
          <Camera size={19} strokeWidth={2} aria-hidden />
        </button>
        <div className="video-volume">
          <button
            type="button"
            className="viewer-icon"
            aria-label={muteLabel}
            title={`${muteLabel} (M)`}
            onClick={player.toggleMute}
          >
            <VolumeIcon size={19} strokeWidth={2} aria-hidden />
          </button>
          <VolumeSlider player={player} />
        </div>
        <Popover
          open={keysOpen}
          onClose={() => onKeysOpen(false)}
          side="above"
          label={t.keyboardShortcuts}
          className="video-keys"
          trigger={
            <button
              type="button"
              className="viewer-icon"
              aria-label={t.keyboardShortcuts}
              aria-expanded={keysOpen}
              title={`${t.keyboardShortcuts} (?)`}
              onClick={() => onKeysOpen(!keysOpen)}
            >
              <Keyboard size={19} strokeWidth={2} aria-hidden />
            </button>
          }
        >
          <KeysList />
        </Popover>
        <button
          type="button"
          className="viewer-icon"
          aria-label={fullscreen ? t.exitFullScreen : t.fullScreen}
          title={`${fullscreen ? t.exitFullScreen : t.fullScreen} (F)`}
          onClick={onFullScreen}
        >
          {fullscreen ? <Minimize size={18} strokeWidth={2} aria-hidden /> : <Maximize size={18} strokeWidth={2} aria-hidden />}
        </button>
      </div>
    </div>
  );
}
