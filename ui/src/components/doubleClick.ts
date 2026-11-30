// A double-click counts only where both of its clicks were. Its first click may put something new under the pointer
// (an album opened, the timeline shown at a photo, the viewer), and its second click then lands on that: there, neither
// the second click nor the double-click does anything.

let firstPress: EventTarget | null = null;
/** Whether the last press was a finger's or a pen's rather than the mouse's: a tap goes as set for the touchscreen. */
let touched = false;

function note(event: MouseEvent) {
  if (event.detail <= 1) {
    firstPress = event.target;
  }
}

function notePointer(event: PointerEvent) {
  touched = event.pointerType === "touch" || event.pointerType === "pen";
}

/** Notes where each press starts that is no second click, and what made it, for the whole page; the function
 * returned stops it. */
export function trackFirstPresses(page: Document = document): () => void {
  page.addEventListener("mousedown", note, true);
  page.addEventListener("pointerdown", notePointer, true);
  return () => {
    page.removeEventListener("mousedown", note, true);
    page.removeEventListener("pointerdown", notePointer, true);
    firstPress = null;
    touched = false;
  };
}

/** Whether the last press was made with a finger or a pen. */
export function pressedByTouch(): boolean {
  return touched;
}

/** Whether a click or a double-click counts on the element it reached: a single click always, a second click and a
 * double-click only where the first click was. */
export function countsHere(event: { readonly currentTarget: EventTarget; readonly detail: number }): boolean {
  if (event.detail <= 1 || firstPress === null) {
    return true;
  }
  return firstPress instanceof Node && event.currentTarget instanceof Node && event.currentTarget.contains(firstPress);
}
