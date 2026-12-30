import { toast } from "react-toastify";
import { FiTrash2 } from "react-icons/fi";

/** «It was deleted»: a toast as any other, but dark grey with a bin, not the green of a save. Red is for what went wrong. */
export const toastDeleted = (said: string) => toast.success(said, { className: "toast-deleted", icon: <FiTrash2 aria-hidden="true" /> });
