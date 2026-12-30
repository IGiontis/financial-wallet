import { createElement } from "react";
import { BsCheckLg, BsExclamationLg, BsInfoLg } from "react-icons/bs";
import { cssTransition, toast, type ToastContainerProps, type ToastOptions } from "react-toastify";
import { toastOnPhone } from "./toastPhone";

/** How long a toast stays when nothing else is said (news, an info line): long enough for two short lines. */
export const TOAST_MS = 4000;

/** Per kind: «saved» is a glance; an error or a warning carries what to do next, so it stays longer. */
export const TOAST_MS_BY_TYPE = { success: 2800, error: 6000, warning: 6000 } as const;

/** In as a drop that opens into a pill, out the same way back (styles/theme.css, shared/motion/motion.css). */
const ToastDrop = cssTransition({ enter: "toast-enter", exit: "toast-exit" });

const MARK = { success: BsCheckLg, error: BsExclamationLg, warning: BsExclamationLg, info: BsInfoLg, default: BsInfoLg };

/**
 * At the top, the newest first: in the middle on a phone, at the right on a wider screen (styles/theme.css). Decided once, when
 * the app starts: a phone on its side counts as a phone (toastPhone.ts), so a turn does not move it. No ✕: a tap or a swipe
 * sends it away, and so does its time.
 */
export const TOAST_CONTAINER: ToastContainerProps = (() => {
  const phone = toastOnPhone();
  return {
    position: phone ? "top-center" : "top-right",
    autoClose: TOAST_MS,
    hideProgressBar: true,
    closeButton: false,
    icon: ({ type }) => createElement(MARK[type], { "aria-hidden": true }),
    newestOnTop: true,
    closeOnClick: true,
    pauseOnHover: true,
    pauseOnFocusLoss: true,
    draggable: true,
    draggableDirection: phone ? "y" : "x",
    draggablePercent: 25,
    limit: 3,
    theme: "light",
    transition: ToastDrop,
  } satisfies ToastContainerProps;
})();

let installed = false;

/** Wraps `toast.success/error/warning` once, so each kind's default `autoClose` is its own. A call that passes one keeps it. */
export function installToastDefaults() {
  if (installed) return;
  installed = true;
  for (const type of ["success", "error", "warning"] as const) {
    const show = toast[type];
    toast[type] = ((content: Parameters<typeof show>[0], options?: ToastOptions) => show(content, { autoClose: TOAST_MS_BY_TYPE[type], ...options })) as typeof show;
  }
}
