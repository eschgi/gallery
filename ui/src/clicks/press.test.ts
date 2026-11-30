import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { holdPress } from "./press";

const press = { button: 0, pointerType: "mouse", clientX: 100, clientY: 100 };

function pointer(type: string, x = 100, y = 100) {
  window.dispatchEvent(new MouseEvent(type, { clientX: x, clientY: y }));
}

describe("holdPress", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    document.body.replaceChildren();
  });

  it("fires once held long enough, and swallows the click its release makes", () => {
    const fire = vi.fn<(at: { x: number; y: number }) => void>();
    holdPress(press, 500, fire);
    expect(document.querySelector(".hold-ring")).not.toBeNull();
    vi.advanceTimersByTime(499);
    expect(fire).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(fire).toHaveBeenCalledWith({ x: 100, y: 100 });
    expect(document.querySelector(".hold-ring")).toBeNull();

    const button = document.createElement("button");
    const clicked = vi.fn<() => void>();
    button.addEventListener("click", clicked);
    document.body.append(button);
    pointer("pointerup");
    button.click();
    expect(clicked).not.toHaveBeenCalled();
  });

  it("does nothing once released or moved away before the time, nor for the right button or a finger", () => {
    const fire = vi.fn<(at: { x: number; y: number }) => void>();
    holdPress(press, 300, fire);
    pointer("pointerup");
    holdPress(press, 300, fire);
    pointer("pointermove", 103, 104);
    pointer("pointermove", 110, 100);
    holdPress({ ...press, button: 2 }, 300, fire);
    holdPress({ ...press, pointerType: "touch" }, 300, fire);
    vi.advanceTimersByTime(1000);
    expect(fire).not.toHaveBeenCalled();
    expect(document.querySelector(".hold-ring")).toBeNull();
  });
});
