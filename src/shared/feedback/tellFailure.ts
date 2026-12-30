import { toast } from "react-toastify";
import { reportAppError } from "../../lib/errorReport";

/** What the reader asked for did not go through: said to them in their words, and the error itself told to us (`reportAppError`). */
export const tellFailure = (words: string, error: unknown) => {
  toast.error(words);
  reportAppError(error);
};
