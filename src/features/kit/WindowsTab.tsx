import { useState } from "react";
import { toast } from "react-toastify";
import { ConfirmSheet } from "../incomes/components/ConfirmSheet";
import { ActionButton } from "../../shared/buttons";
import { CheckLines } from "../../shared/components/FormCheck";
import { toastDeleted } from "../../shared/feedback/toastDeleted";
import { useCurrencyConverter } from "../../shared/hooks/useCurrencyConverter";
import { EditForm } from "./EditForm";
import { ExpenseForm } from "./ExpenseForm";
import { KitPart } from "./KitPart";
import { KitWindow } from "./KitWindow";
import { RecordView } from "./RecordView";
import { TwoViews } from "./TwoViews";

/** Windows and what the app says when something is done. */
export function WindowsTab() {
  const { format } = useCurrencyConverter();
  const [asking, setAsking] = useState(false);
  const sure = () => {
    toastDeleted("Το εισόδημα διαγράφηκε");
    setAsking(false);
  };
  return (
    <>
      <KitWindow title="Φόρμα με βήματα" note="Ο τόνος μόνο στην κεφαλίδα." form>
        {(close) => <ExpenseForm onClose={close} />}
      </KitWindow>
      <KitWindow title="Παράθυρο που δείχνει μια εγγραφή">{(close) => <RecordView onClose={close} />}</KitWindow>
      <KitWindow title="Παράθυρο με δεύτερη όψη" note="Η δεύτερη έρχεται από δεξιά, στο ‹ η πρώτη γυρίζει από αριστερά.">
        {(close) => <TwoViews onClose={close} />}
      </KitWindow>
      <KitWindow title="Επεξεργασία χωρίς αλλαγή" form>
        {(close) => <EditForm onClose={close} />}
      </KitWindow>
      <KitPart title="Ερώτηση πριν από κάτι που δεν γυρίζει πίσω">
        <ActionButton intent="danger" onClick={() => setAsking(true)}>
          Ρώτα με
        </ActionButton>
        {asking && (
          <ConfirmSheet title="Διαγραφή εισοδήματος;" body="Φεύγει και η συναλλαγή του." confirmLabel="Διαγραφή" onConfirm={sure} onClose={() => setAsking(false)}>
            <CheckLines lines={[{ label: "Έσοδα του μήνα", value: format(727.88), sub: `από ${format(1977.88)}` }]} />
          </ConfirmSheet>
        )}
      </KitPart>
      <KitPart title="Μηνύματα" note="Στο κινητό γεμάτη μπάρα πάνω από το «+».">
        <div className="d-flex flex-wrap gap-2">
          <ActionButton intent="secondary" size="sm" onClick={() => toast.success("Η συναλλαγή αποθηκεύτηκε")}>
            Έγινε
          </ActionButton>
          <ActionButton intent="secondary" size="sm" onClick={() => toastDeleted("Ο στόχος «Διακοπές» διαγράφηκε")}>
            Διαγράφηκε
          </ActionButton>
          <ActionButton intent="secondary" size="sm" onClick={() => toast.info("Συνεχίζει, θα σου πούμε μόλις γίνει")}>
            Συνεχίζει
          </ActionButton>
          <ActionButton intent="secondary" size="sm" onClick={() => toast.warning("Η κάρτα πάει κάτω από το όριό της")}>
            Προσοχή
          </ActionButton>
          <ActionButton intent="secondary" size="sm" onClick={() => toast.error("Δεν αποθηκεύτηκε, γύρισε όπως ήταν")}>
            Δεν έγινε
          </ActionButton>
        </div>
      </KitPart>
    </>
  );
}
