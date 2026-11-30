// Press and hold with the mouse: a tile held down, not moved, for the time set, selects it or opens the menu, as
// Settings › Clicks and selection says, and the click its release makes then does nothing. A ring fills at the pointer
// while it is held, once the press has lasted longer than a click.

import "./clicks.css";

/** How far the pointer may move and still hold: further, it drags or scrolls. */
const STILL_PX = 6;

function swallow(event: MouseEvent) {
  event.stopPropagation();
  event.preventDefault();
}

/** Swallows the click the pointer's release makes now, so that it selects and opens nothing. */
export function swallowClick() {
  window.addEventListener("click", swallow, { capture: true, once: true });
  setTimeout(() => window.removeEventListener("click", swallow, { capture: true }), 0);
}

function ring(x: number, y: number, ms: number): HTMLElement {
  const element = document.createElement("div");
  element.className = "hold-ring";
  element.setAttribute("aria-hidden", "true");
  element.style.left = `${x}px`;
  element.style.top = `${y}px`;
  element.style.setProperty("--hold-ms", `${ms}ms`);
  const svg = "http://www.w3.org/2000/svg";
  const drawing = document.createElementNS(svg, "svg");
  drawing.setAttribute("viewBox", "0 0 36 36");
  for (const part of ["hold-ring-track", "hold-ring-fill"]) {
    const circle = document.createElementNS(svg, "circle");
    circle.setAttribute("cx", "18");
    circle.setAttribute("cy", "18");
    circle.setAttribute("r", "15");
    circle.setAttribute("pathLength", "100");
    circle.setAttribute("class", part);
    drawing.append(circle);
  }
  element.append(drawing);
  document.body.append(element);
  return element;
}

/** A press of the mouse's main button, held: still down and unmoved after `ms`, `fire` runs with where it was pressed,
 * and the click its release makes is swallowed. A finger's or a pen's press is not the mouse's: its hold is the
 * system's (a `contextmenu`). */
export function holdPress(
  event: { button: number; pointerType: string; clientX: number; clientY: number },
  ms: number,
  fire: (at: { x: number; y: number }) => void,
): void {
  if (event.button !== 0 || event.pointerType !== "mouse") {
    return;
  }
  const at = { x: event.clientX, y: event.clientY };
  const shown = ring(at.x, at.y, ms);
  let fired = false;
  const timer = setTimeout(() => {
    fired = true;
    shown.remove();
    fire(at);
  }, ms);
  const stop = () => {
    clearTimeout(timer);
    shown.remove();
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
    window.removeEventListener("pointercancel", stop);
    window.removeEventListener("blur", stop);
    window.removeEventListener("wheel", stop);
  };
  function move(moved: PointerEvent) {
    if (!fired && Math.hypot(moved.clientX - at.x, moved.clientY - at.y) >= STILL_PX) {
      stop();
    }
  }
  function up() {
    if (fired) {
      swallowClick();
    }
    stop();
  }
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up);
  window.addEventListener("pointercancel", stop);
  window.addEventListener("blur", stop);
  window.addEventListener("wheel", stop, { passive: true });
}
