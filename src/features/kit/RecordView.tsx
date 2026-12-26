import { useState } from "react";
import { ModalBody, ModalHeader } from "reactstrap";
import { FiBell, FiPauseCircle } from "react-icons/fi";
import { toast } from "react-toastify";
import { ActionButton, DeleteButton } from "../../shared/buttons";
import { ActionList, ActionRow } from "../../shared/components/ActionList";
import { DialogFooter } from "../../shared/components/DialogFooter";
import { toastDeleted } from "../../shared/feedback/toastDeleted";
import { useCurrencyConverter } from "../../shared/hooks/useCurrencyConverter";
import { TransactionReviewBody } from "../transactions/components/TransactionReviewBody";

/** A window that SHOWS a record: its two main buttons at the foot, everything else a row, delete last. */
export function RecordView({ onClose }: { onClose: () => void }) {
  const { format } = useCurrencyConverter();
  const [open, setOpen] = useState(false);
  return (
    <>
      <ModalHeader toggle={onClose}>Λογαριασμός</ModalHeader>
      <ModalBody>
        <TransactionReviewBody icon="⚡" name="Ρεύμα" meta="Κάθε δύο μήνες" amount={format(81.7)} amountNote="Λήγει 30 Δεκ 2026" facts={[{ label: "Τελευταία πληρωμή", value: "28 Οκτ 2026" }, { label: "Συνήθως", value: format(76.3) }]} notes="Έρχεται στο e-mail" />
        <ActionList className="mt-3">
          <ActionRow icon={<FiBell />} label="Υπενθύμιση" line="Τρεις μέρες πριν λήξει" expanded={open} onClick={() => setOpen(!open)}>
            <span className="small">Εδώ ανοίγει το πεδίο της.</span>
          </ActionRow>
          <ActionRow icon={<FiPauseCircle />} label="Παύση" line="Δεν μετράει όσο είναι σε παύση" disabled reason="Έχει απλήρωτο μήνα" onClick={onClose} />
          <DeleteButton row what="Ρεύμα" line="Μαζί και οι 6 πληρωμές του" onClick={() => void toastDeleted("Το «Ρεύμα» διαγράφηκε")} />
        </ActionList>
      </ModalBody>
      <DialogFooter main>
        <ActionButton intent="edit" onClick={onClose}>
          Επεξεργασία
        </ActionButton>
        <ActionButton intent="confirm" onClick={() => toast.success("Πληρώθηκε")}>
          Πληρώθηκε
        </ActionButton>
      </DialogFooter>
    </>
  );
}
