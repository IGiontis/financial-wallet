import { ModalBody, ModalHeader } from "reactstrap";
import { FiEdit2 } from "react-icons/fi";
import { ActionList, ActionRow } from "../../shared/components/ActionList";
import { ActionsButton } from "../../shared/components/ActionsButton";
import { DialogFooter } from "../../shared/components/DialogFooter";
import { SteadyScreens } from "../../shared/components/SteadyScreens";
import { ViewBack } from "../../shared/components/ViewBack";
import { useWindowViews } from "../../shared/hooks/useWindowViews";

const VIEWS = ["read", "actions"] as const;

/** One window, two views: the first to read, what can be done behind «Ενέργειες», and «‹» back. */
export function TwoViews({ onClose }: { onClose: () => void }) {
  const { view, depth, back, toActions } = useWindowViews(VIEWS);
  const actions = view === "actions";
  return (
    <>
      <SteadyScreens step={view} depth={depth} />
      <ModalHeader toggle={onClose}>
        {actions && <ViewBack {...back} />}
        {actions ? "Ενέργειες" : "Νερό"}
      </ModalHeader>
      <ModalBody>
        {actions ? (
          <ActionList>
            <ActionRow icon={<FiEdit2 />} label="Επεξεργασία" line="Όνομα, ποσό, κάθε πότε" onClick={onClose} />
          </ActionList>
        ) : (
          <p className="mb-0">Πληρώθηκε 15 Δεκ 2026. Επόμενη 15 Ιαν 2027.</p>
        )}
      </ModalBody>
      {!actions && (
        <DialogFooter main>
          <ActionsButton {...toActions} />
        </DialogFooter>
      )}
    </>
  );
}
