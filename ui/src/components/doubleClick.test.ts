import { afterEach, describe, expect, it } from "vitest";
import { countsHere, trackFirstPresses } from "./doubleClick";

function press(target: Element, detail: number) {
  target.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, detail }));
}

describe("countsHere", () => {
  let stop: (() => void) | null = null;
  afterEach(() => {
    stop?.();
    stop = null;
    document.body.replaceChildren();
  });

  it("counts a double-click whose two clicks were on the same element", () => {
    stop = trackFirstPresses();
    const tile = document.createElement("button");
    const image = document.createElement("img");
    tile.append(image);
    document.body.append(tile);
    press(image, 1);
    press(image, 2);
    expect(countsHere({ currentTarget: tile, detail: 2 })).toBe(true);
  });

  it("does not count the second click on what the first one put under the pointer", () => {
    stop = trackFirstPresses();
    const card = document.createElement("button");
    const tile = document.createElement("button");
    document.body.append(card, tile);
    press(card, 1);
    press(tile, 2);
    expect(countsHere({ currentTarget: tile, detail: 2 })).toBe(false);
  });

  it("always counts a single click, and the keyboard's", () => {
    stop = trackFirstPresses();
    const card = document.createElement("button");
    const tile = document.createElement("button");
    document.body.append(card, tile);
    press(card, 1);
    expect(countsHere({ currentTarget: tile, detail: 1 })).toBe(true);
    expect(countsHere({ currentTarget: tile, detail: 0 })).toBe(true);
  });
});
