import { cssTransition, toast, type ToastContainerProps, type ToastOptions } from "react-toastify";
import { toastOnPhone } from "./toastPhone";

/** How long a toast stays when nothing else is said (news, an info line): long enough for two short lines. */
export const TOAST_MS = 4000;

/** Per kind: «saved» is a glance; an error or a warning carries what to do next, so it stays longer. */
export const TOAST_MS_BY_TYPE = { success: 2800, error: 6000, warning: 6000 } as const;

/** The dialogs' motion for toasts: a short travel and a fade (styles/theme.css, `toast-enter`). */
export const ToastRise = cssTransition({ enter: "toast-enter", exit: "toast-exit" });

/**
 * On a phone at the BOTTOM, by the thumb, the newest lowest; at the top while a dialog is open, clear of its buttons
 * (styles/theme.css). On a wider screen at the TOP-RIGHT, newest first. Decided once, when the app starts: a phone on its
 * side counts as a phone (toastPhone.ts), so a turn does not move it.
 */
export const TOAST_CONTAINER: ToastContainerProps = (() => {
  const phone = toastOnPhone();
  return {
    position: phone ? "bottom-center" : "top-right",
    autoClose: TOAST_MS,
    hideProgressBar: true,
    newestOnTop: !phone,
    closeOnClick: true,
    pauseOnHover: true,
    pauseOnFocusLoss: true,
    draggable: true,
    draggableDirection: phone ? "y" : "x",
    draggablePercent: 25,
    limit: 3,
    theme: "light",
    transition: ToastRise,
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
