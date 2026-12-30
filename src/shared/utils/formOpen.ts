/** Is a dialog open? */
export const dialogOpen = () => typeof document !== "undefined" && document.querySelector(".modal.show") !== null;

/** On a form that stands on a page, once something is typed in it: `formsClosed` waits for it as for a dialog. */
export const formInUse = (typed: boolean) => (typed ? { "data-form-in-use": "" } : {});

const LOOK_AGAIN_MS = 400;
const formOpen = () => typeof document !== "undefined" && document.querySelector(".modal, [data-form-in-use]") !== null;

/** Resolves once no form is open, for what must not change under a half-filled one (the exchange rates). */
export async function formsClosed(): Promise<void> {
  while (formOpen()) await new Promise((resolve) => setTimeout(resolve, LOOK_AGAIN_MS));
}
