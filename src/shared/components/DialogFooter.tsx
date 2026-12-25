import type { ReactNode } from "react";
import { ModalFooter } from "reactstrap";
import styles from "../css/DialogFooter.module.css";

interface FooterProps {
  children?: ReactNode;
  className?: string;
  /** The same footer as a plain `<div>`, for a wizard laid out across a PAGE (reference: `ClosingWizard`). */
  bare?: boolean;
}

/** Delete stands in the footer of a window that SHOWS a record; the way back, in a form's or a wizard's. Never both. */
type FooterSlots = { remove?: ReactNode; back?: undefined; main?: false } | { remove?: undefined; back?: ReactNode; main?: false } | { remove?: undefined; back?: undefined; main: true };

/**
 * Every dialog's and wizard's footer (rule 15b):
 *
 *   a form or a wizard        [‹ Πίσω / Ακύρωση] ……… [Επόμενο › / Αποθήκευση]
 *   a record, few actions     [🗑 Διαγραφή] ……………… [Επεξεργασία]
 *   a record, with a list     [Προσθήκη] [Ανάληψη]            — `main`: they share its width
 *
 * The buttons of one footer are equally tall; on a phone the way back stays on one line and the way forward takes the
 * rest, so buttons and the `UnchangedHint` are its direct children (a fragment is fine), never in a `<div>`.
 *
 * With `main` the rest of the record's actions, delete last, are an `ActionList` in the body. Never a «Κλείσιμο»:
 * the × in the header does that. One filled button at most (`windowButtons.test.ts`).
 */
export function DialogFooter({ remove, back, main = false, children, className, bare = false }: FooterProps & FooterSlots) {
  const parts = (
    <>
      {!main && <div className={styles.left}>{remove ?? back}</div>}
      <div className={styles.group}>{children}</div>
    </>
  );
  const classes = [styles.foot, remove ? styles.record : "", main ? styles.main : "", className ?? ""].filter(Boolean).join(" ");
  return bare ? <div className={classes}>{parts}</div> : <ModalFooter className={classes}>{parts}</ModalFooter>;
}

export default DialogFooter;
