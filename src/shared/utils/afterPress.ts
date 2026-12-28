let pressed = false;
if (typeof window !== "undefined") {
  window.addEventListener("mousedown", () => (pressed = true), true);
  window.addEventListener("mouseup", () => (pressed = false), true);
}

/**
 * Runs `then` once the press under way is over, or at once when there is none. For what a field shows as it is left: a line
 * that pushes the button down between the press and its release would lose the tap.
 */
export function afterPress(then: () => void) {
  if (pressed) window.addEventListener("mouseup", () => setTimeout(then), { once: true });
  else then();
}
