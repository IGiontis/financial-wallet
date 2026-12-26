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
 * Every dialog's and wizard's footer:
 *
 *   a form or a wizard        [‹ Πίσω / Ακύρωση] ……… [Επόμενο › / Αποθήκευση]
 *   a record, few actions     [🗑 Διαγραφή] ……………… [Επεξεργασία]
 *   a record, with a list     [Προσθήκη] [Ανάληψη]            — `main`: they share its width, the rest is an `ActionList`
 *
 * Buttons and the `UnchangedHint` are its direct children (a fragment is fine), never in a `<div>`: the phone layout needs
 * it. Never a «Κλείσιμο» (the header's × does that); one filled button at most (`windowButtons.test.ts`).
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
