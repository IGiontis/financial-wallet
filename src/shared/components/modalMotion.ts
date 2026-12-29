import { Modal } from "reactstrap";
import { shake } from "../motion/wrongField";

/** How long Reactstrap keeps a closing dialog in the page. Must agree with `--motion-modal` in styles/shape.css, the fade's own length. */
export const MODAL_MS = 220;

/** A frame's grace on the way out, so the last step of the fade is drawn before the dialog goes. */
const EXIT_MS = MODAL_MS + 20;

/**
 * Makes the browser settle the styles of what has just been put in the page: a transition runs only from a settled style,
 * so a dialog given `.show` in the tick it was mounted would appear with no fade.
 */
const settle = () => {
  if (typeof document !== "undefined") void document.body.offsetHeight;
};

/**
 * Reactstrap adds `.show`, which the fade runs on, only after a 300ms opening timer: a dialog in the page but invisible. The
 * opening timer goes to nothing and the closing one to the fade's length. Set on Reactstrap's defaults, so every dialog
 * moves alike. A press outside one that does not close there (`FORM_MODAL`), or Escape where it is refused, shakes the whole
 * window, in place of Reactstrap's own barely seen swelling. Called once, from App.tsx, before anything renders.
 */
export function installModalMotion() {
  const defaults = (Modal as unknown as { defaultProps: Record<string, unknown> }).defaultProps;
  // Getters, read on every render.
  defaults.modalTransition = {
    get timeout() {
      return timeouts();
    },
    onEnter: settle,
  };
  defaults.backdropTransition = {
    mountOnEnter: true,
    get timeout() {
      return timeouts();
    },
    onEnter: settle,
  };
  (Modal.prototype as unknown as { handleStaticBackdropAnimation: () => void }).handleStaticBackdropAnimation = function (this: { _dialog?: HTMLElement | null }) {
    if (this._dialog) shake(this._dialog);
  };
}

/** The fade runs under reduced motion too — only the rise is dropped — so the exit always waits for it. */
const timeouts = () => ({ enter: 0, exit: EXIT_MS });
