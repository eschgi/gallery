// A double-click counts only where both of its clicks were. Its first click may put something new under the pointer
// (an album opened, the timeline shown at a photo, the viewer), and its second click then lands on that: there, neither
// the second click nor the double-click does anything.

let firstPress: EventTarget | null = null;

function note(event: MouseEvent) {
  if (event.detail <= 1) {
    firstPress = event.target;
  }
}

/** Notes where each press starts that is no second click, for the whole page; the function returned stops it. */
export function trackFirstPresses(page: Document = document): () => void {
  page.addEventListener("mousedown", note, true);
  return () => {
    page.removeEventListener("mousedown", note, true);
    firstPress = null;
  };
}

/** Whether a click or a double-click counts on the element it reached: a single click always, a second click and a
 * double-click only where the first click was. */
export function countsHere(event: { readonly currentTarget: EventTarget; readonly detail: number }): boolean {
  if (event.detail <= 1 || firstPress === null) {
    return true;
  }
  return firstPress instanceof Node && event.currentTarget instanceof Node && event.currentTarget.contains(firstPress);
}
