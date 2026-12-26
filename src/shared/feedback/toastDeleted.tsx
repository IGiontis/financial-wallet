import { toast } from "react-toastify";
import { FiTrash2 } from "react-icons/fi";
import { toastOnPhone } from "../../lib/toastPhone";

/** «It was deleted»: a toast as any other, but on a phone its bar is red with a bin, not the green of a save. */
export const toastDeleted = (said: string) =>
  toastOnPhone() ? toast.success(said, { className: "toast-deleted", icon: <FiTrash2 aria-hidden="true" /> }) : toast.success(said);
