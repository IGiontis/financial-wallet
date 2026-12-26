import { useState, type ReactNode } from "react";
import { Modal } from "reactstrap";
import { ActionButton } from "../../shared/buttons";
import { FORM_MODAL } from "../../shared/components/formModal";
import { KitPart } from "./KitPart";
import styles from "./css/Kit.module.css";

/** A window drawn in the page, so it is seen in every look at once, and a button that opens the same one over it. */
export function KitWindow({ title, note, form = false, children }: { title: string; note?: string; /** It takes data: a tap outside does not close it. */ form?: boolean; children: (close: () => void) => ReactNode }) {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  return (
    <KitPart title={title} note={note}>
      <div className={`modal position-static d-block ${styles.window}`}>
        <div className="modal-content">{children(() => undefined)}</div>
      </div>
      <ActionButton intent="accent" size="sm" className="mt-3" onClick={() => setOpen(true)}>
        Άνοιξέ το
      </ActionButton>
      <Modal isOpen={open} toggle={close} centered scrollable {...(form ? FORM_MODAL : {})}>
        {children(close)}
      </Modal>
    </KitPart>
  );
}
