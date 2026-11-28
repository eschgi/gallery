// Whether the window fills the screen, kept in one place: F11 toggles it anywhere, the viewer has a button for it, and a
// slideshow plays in it. Esc leaves it before it closes anything, unless a dialog, a popover or the slideshow is open:
// they close first, the slideshow leaving full screen as it goes.

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useBackend } from "./app";

interface FullscreenValue {
  fullscreen: boolean;
  setFullscreen(fullscreen: boolean): void;
}

const FullscreenContext = createContext<FullscreenValue | null>(null);

/** What closes itself on Esc before full screen is left. */
const CLOSES_ON_ESCAPE = ".dialog-backdrop, .popover, .slideshow";

export function FullscreenProvider({ children }: { children: ReactNode }) {
  const backend = useBackend();
  const [fullscreen, setState] = useState(false);
  const current = useRef(fullscreen);

  const setFullscreen = useCallback(
    (value: boolean) => {
      current.current = value;
      setState(value);
      void backend.setFullscreen(value).catch(() => undefined);
    },
    [backend],
  );

  useEffect(() => {
    // Before every other key handler: Esc is full screen's while the window fills the screen.
    const key = (event: KeyboardEvent) => {
      if (event.key === "F11") {
        event.preventDefault();
        setFullscreen(!current.current);
      } else if (event.key === "Escape" && current.current && !document.querySelector(CLOSES_ON_ESCAPE)) {
        event.preventDefault();
        event.stopImmediatePropagation();
        setFullscreen(false);
      }
    };
    window.addEventListener("keydown", key, { capture: true });
    return () => window.removeEventListener("keydown", key, { capture: true });
  }, [setFullscreen]);

  const value = useMemo(() => ({ fullscreen, setFullscreen }), [fullscreen, setFullscreen]);
  return <FullscreenContext.Provider value={value}>{children}</FullscreenContext.Provider>;
}

export function useFullscreen(): FullscreenValue {
  const value = useContext(FullscreenContext);
  if (!value) {
    throw new Error("useFullscreen outside FullscreenProvider");
  }
  return value;
}

/**
 * Whether the pointer and the keys have rested for `delay` milliseconds while `active`: the controls of the slideshow
 * and of the viewer in full screen fade away then, and come back at the next move.
 */
export function useIdle(active: boolean, delay = 2500): boolean {
  const [idle, setIdle] = useState(false);
  const [wasActive, setWasActive] = useState(active);
  if (wasActive !== active) {
    setWasActive(active);
    setIdle(false);
  }
  useEffect(() => {
    if (!active) {
      return undefined;
    }
    let timer = window.setTimeout(() => setIdle(true), delay);
    const wake = () => {
      setIdle(false);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setIdle(true), delay);
    };
    const events = ["pointermove", "pointerdown", "keydown", "wheel"] as const;
    for (const name of events) {
      window.addEventListener(name, wake, { passive: true });
    }
    return () => {
      window.clearTimeout(timer);
      for (const name of events) {
        window.removeEventListener(name, wake);
      }
    };
  }, [active, delay]);
  return active && idle;
}
