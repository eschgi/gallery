import { describe, expect, it } from "vitest";
import {
  choose,
  clickAct,
  dragAct,
  EXPLORER_CLICKS,
  holdAct,
  menuAct,
  PHONE_CLICKS,
  spaceAct,
  type ClickKeys,
} from "./clicks";

const plain: ClickKeys = { ctrl: false, shift: false, touch: false };

describe("clickAct", () => {
  it("selects with one click and leaves opening to the double-click, as in Explorer", () => {
    for (const kind of ["item", "file", "folder"] as const) {
      expect(clickAct(EXPLORER_CLICKS, kind, plain, false)).toBe("only");
      expect(clickAct(EXPLORER_CLICKS, kind, plain, true)).toBe("only");
    }
  });

  it("opens with one click, and adds one more once something is selected, as on a phone", () => {
    expect(clickAct(PHONE_CLICKS, "item", plain, false)).toBe("open");
    expect(clickAct(PHONE_CLICKS, "folder", plain, false)).toBe("open");
    expect(clickAct(PHONE_CLICKS, "file", plain, true)).toBe("toggle");
  });

  it("goes by the kind of tile: photos may open while files and folders select", () => {
    const own = { ...EXPLORER_CLICKS, preset: "own" as const, photoClick: "open" as const };
    expect(clickAct(own, "item", plain, false)).toBe("open");
    expect(clickAct(own, "file", plain, false)).toBe("only");
    expect(clickAct(own, "folder", plain, false)).toBe("only");
  });

  it("still opens while something is selected, when set so", () => {
    const own = { ...PHONE_CLICKS, preset: "own" as const, whileSelected: "open" as const, fileClick: "select" as const };
    expect(clickAct(own, "item", plain, true)).toBe("open");
    expect(clickAct(own, "file", plain, true)).toBe("only");
  });

  it("keeps Ctrl and Shift as they are, whatever is set", () => {
    for (const clicks of [EXPLORER_CLICKS, PHONE_CLICKS]) {
      expect(clickAct(clicks, "item", { ...plain, ctrl: true }, false)).toBe("toggle");
      expect(clickAct(clicks, "folder", { ...plain, shift: true }, true)).toBe("range");
    }
  });

  it("takes a tap as set for the touchscreen, not for the mouse", () => {
    const own = { ...EXPLORER_CLICKS, preset: "own" as const, tap: "open" as const };
    expect(clickAct(own, "item", { ...plain, touch: true }, false)).toBe("open");
    expect(clickAct(own, "item", plain, false)).toBe("only");
    expect(clickAct(PHONE_CLICKS, "file", { ...plain, touch: true }, true)).toBe("toggle");
  });
});

describe("the other ways", () => {
  it("selects with Space, one more with Ctrl and a range with Shift", () => {
    expect(spaceAct({ ctrl: false, shift: false })).toBe("only");
    expect(spaceAct({ ctrl: true, shift: false })).toBe("toggle");
    expect(spaceAct({ ctrl: false, shift: true })).toBe("range");
  });

  it("opens the menu or selects with the right button and a finger held, and always the menu by the keyboard", () => {
    expect(menuAct(EXPLORER_CLICKS, "right")).toBe("menu");
    expect(menuAct(EXPLORER_CLICKS, "touch")).toBe("menu");
    expect(menuAct(PHONE_CLICKS, "touch")).toBe("toggle");
    const own = { ...EXPLORER_CLICKS, preset: "own" as const, rightClick: "select" as const };
    expect(menuAct(own, "right")).toBe("toggle");
    expect(menuAct(own, "key")).toBe("menu");
  });

  it("does nothing with the mouse held unless set to", () => {
    expect(holdAct(EXPLORER_CLICKS)).toBeNull();
    expect(holdAct(PHONE_CLICKS)).toBe("toggle");
    expect(holdAct({ ...EXPLORER_CLICKS, pressAndHold: "menu" })).toBe("menu");
  });

  it("drags as set, Ctrl copying and Shift moving whatever is set", () => {
    expect(dragAct(EXPLORER_CLICKS, { ctrl: false, shift: false })).toBe("move");
    const copying = { ...EXPLORER_CLICKS, drag: "copy" as const };
    expect(dragAct(copying, { ctrl: false, shift: false })).toBe("copy");
    expect(dragAct(copying, { ctrl: false, shift: true })).toBe("move");
    const asking = { ...EXPLORER_CLICKS, drag: "ask" as const };
    expect(dragAct(asking, { ctrl: false, shift: false })).toBe("ask");
    expect(dragAct(asking, { ctrl: true, shift: false })).toBe("copy");
  });
});

describe("choose", () => {
  it("makes any change the user's own, and a change back the preset again", () => {
    const own = choose(EXPLORER_CLICKS, "circles", "always");
    expect(own.preset).toBe("own");
    expect(own.circles).toBe("always");
    expect(choose(own, "circles", "hover").preset).toBe("explorer");
    let phone = EXPLORER_CLICKS;
    for (const key of ["photoClick", "fileClick", "folderClick", "tap"] as const) {
      phone = choose(phone, key, "open");
    }
    phone = choose(phone, "whileSelected", "add");
    phone = choose(phone, "pressAndHold", "select");
    expect(choose(phone, "touchHold", "select")).toEqual(PHONE_CLICKS);
  });
});
