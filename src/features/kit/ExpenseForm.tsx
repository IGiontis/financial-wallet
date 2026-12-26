import { useId, useState } from "react";
import { FormFeedback, FormGroup, Label, ModalBody, ModalHeader } from "reactstrap";
import { FiChevronLeft, FiChevronRight } from "react-icons/fi";
import { toast } from "react-toastify";
import { ActionButton } from "../../shared/buttons";
import { ChoiceTiles } from "../../shared/components/ChoiceTiles";
import { DialogFooter } from "../../shared/components/DialogFooter";
import { CheckLines, FormCheck } from "../../shared/components/FormCheck";
import { moneyToneHead } from "../../shared/components/formModal";
import { MoneyInput } from "../../shared/components/MoneyInput";
import { RequiredMark } from "../../shared/components/RequiredMark";
import { useCurrencyConverter } from "../../shared/hooks/useCurrencyConverter";
import { WizardSteps } from "../transactions/components/WizardSteps";

const STEPS = ["where", "amount", "check"] as const;
type Step = (typeof STEPS)[number];
const NAMES: Record<Step, string> = { where: "Από πού", amount: "Ποσό", check: "Έλεγχος" };
const PLACES = [
  { key: "card", icon: "🏦", title: "Κάρτα μισθοδοσίας", has: 1240.5 },
  { key: "cash", icon: "👛", title: "Πορτοφόλι", has: 530.82 },
] as const;

/** A form's window: the tone on its header, the steps, one filled button, and a check at the end. */
export function ExpenseForm({ onClose }: { onClose: () => void }) {
  const { format } = useCurrencyConverter();
  const id = useId();
  const [step, setStep] = useState<Step>("where");
  const [place, setPlace] = useState<(typeof PLACES)[number]["key"]>("card");
  const [amount, setAmount] = useState("");
  const [tried, setTried] = useState(false);
  const missing = tried && !(Number(amount) > 0);

  const next = () => {
    if (step === "where") return setStep("amount");
    setTried(true);
    if (Number(amount) > 0) setStep("check");
  };
  const back = () => (step === "where" ? onClose() : setStep(STEPS[STEPS.indexOf(step) - 1]));
  const save = () => {
    toast.success("Η συναλλαγή αποθηκεύτηκε");
    setStep("where");
    onClose();
  };

  return (
    <>
      <ModalHeader toggle={onClose} className={moneyToneHead("expense")}>
        Νέο έξοδο
      </ModalHeader>
      <ModalBody>
        <WizardSteps steps={STEPS} current={step} onGo={setStep} label={(one) => NAMES[one]} />
        {step === "where" && <ChoiceTiles label="Από πού βγήκαν;" value={place} onPick={setPlace} choices={PLACES.map(({ has, ...one }) => ({ ...one, side: format(has) }))} />}
        {step === "amount" && (
          <FormGroup className="mb-0">
            <Label for={id}>
              Πόσα έδωσες;
              <RequiredMark />
            </Label>
            <MoneyInput id={id} required value={amount} onChange={setAmount} invalid={missing}>
              <FormFeedback>Γράψε πόσα έδωσες.</FormFeedback>
            </MoneyInput>
          </FormGroup>
        )}
        {step === "check" && (
          <FormCheck<Step> icon="🛒" title="Σούπερ μάρκετ" meta="Έξοδο" figure={format(Number(amount))} line="Βγαίνουν από την κάρτα" tone="expense" rows={[{ step: "where", title: PLACES.find(({ key }) => key === place)!.title, sub: "Από εδώ βγήκαν" }]} onGo={setStep} without={["σημειώσεις"]}>
            <CheckLines title="Τι θα γίνει" lines={[{ label: "Έξοδα του μήνα", value: format(1486.99 + Number(amount)), sub: `από ${format(1486.99)}` }]} />
          </FormCheck>
        )}
      </ModalBody>
      <DialogFooter
        back={
          <ActionButton intent="back" onClick={back}>
            {step === "where" ? (
              "Ακύρωση"
            ) : (
              <>
                <FiChevronLeft aria-hidden /> Πίσω
              </>
            )}
          </ActionButton>
        }
      >
        {step === "check" ? (
          <ActionButton intent="save" onClick={save}>
            Αποθήκευση
          </ActionButton>
        ) : (
          <ActionButton intent="next" onClick={next}>
            Επόμενο <FiChevronRight aria-hidden />
          </ActionButton>
        )}
      </DialogFooter>
    </>
  );
}
