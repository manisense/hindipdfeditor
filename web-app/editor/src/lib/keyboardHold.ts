/**
 * Phones (iOS Safari above all) open the on-screen keyboard only for a text field focused during
 * the tap itself. Opening a line for editing takes a moment (its preview is built first), so the
 * real text box gets focus too late. During the tap, an invisible field takes focus instead; the
 * keyboard opens for it and stays open when focus moves on to the real text box.
 */

/** How long the invisible field waits for the real text box, in ms. */
const HOLD_MS = 8000;

/** Whether this device's main pointer is a finger. */
export function prefersTouch(): boolean {
  return typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches;
}

/**
 * Focuses an invisible text field now, so the keyboard opens; it removes itself as soon as focus
 * goes elsewhere, or after a few seconds. Call it inside the tap's handler, before any await.
 *
 * @param clientYPx Where the tap was, in CSS px from the top of the viewport; the field sits
 *   there so the browser does not scroll to it.
 * @returns A function that removes the field early (the edit was cancelled).
 */
export function holdKeyboard(clientYPx: number): () => void {
  const field = document.createElement("textarea");
  field.setAttribute("aria-hidden", "true");
  field.tabIndex = -1;
  Object.assign(field.style, {
    position: "fixed",
    left: "0",
    top: `${Math.max(0, Math.round(clientYPx))}px`,
    width: "1px",
    height: "1px",
    opacity: "0",
    fontSize: "16px", // smaller text makes iOS zoom the page
    border: "0",
    padding: "0",
    pointerEvents: "none",
  });
  document.body.appendChild(field);
  let timer = 0;
  const release = () => {
    window.clearTimeout(timer);
    field.removeEventListener("blur", release);
    field.remove();
  };
  field.addEventListener("blur", release);
  timer = window.setTimeout(() => field.blur(), HOLD_MS);
  field.focus({ preventScroll: true });
  return release;
}
