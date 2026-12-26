import { useId, useState } from "react";
import { Input, Label, ModalBody, ModalHeader } from "reactstrap";
import { toast } from "react-toastify";
import { ActionButton } from "../../shared/buttons";
import { DialogFooter } from "../../shared/components/DialogFooter";
import { UnchangedHint } from "../../shared/components/UnchangedHint";
import { useFormChanged } from "../../shared/hooks/useFormChanged";

const STORED = { name: "Ρεύμα" };

/** An edit: Save stays shut, and says why, until something really changes. */
export function EditForm({ onClose }: { onClose: () => void }) {
  const id = useId();
  const [name, setName] = useState(STORED.name);
  const { unchanged } = useFormChanged(STORED, { name });
  const save = () => {
    if (unchanged) return;
    toast.success("Το όνομα άλλαξε");
    setName(STORED.name);
    onClose();
  };
  return (
    <>
      <ModalHeader toggle={onClose}>Αλλαγή ονόματος</ModalHeader>
      <ModalBody>
        <Label for={id}>Όνομα</Label>
        <Input id={id} value={name} onChange={(event) => setName(event.target.value)} />
      </ModalBody>
      <DialogFooter
        back={
          <ActionButton intent="cancel" onClick={onClose}>
            Ακύρωση
          </ActionButton>
        }
      >
        <UnchangedHint show={unchanged} />
        <ActionButton intent="save" disabled={unchanged} onClick={save}>
          Αποθήκευση
        </ActionButton>
      </DialogFooter>
    </>
  );
}
