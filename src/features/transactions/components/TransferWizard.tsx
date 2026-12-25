import { useMemo, useState, type ReactNode } from "react";
import { celebrateSave } from "../../../shared/feedback/saveFeedback";
import { Link } from "react-router-dom";
import { FormFeedback, FormGroup, Input, Label, Modal, ModalBody, ModalHeader } from "reactstrap";
import { ActionButton } from "../../../shared/buttons";
import { useTranslation } from "react-i18next";
import { toast } from "react-toastify";
import { DateField } from "../../../shared/components/DateField";
import { SpendNote } from "../../accounts/SpendNote";
import { useSpendCheck } from "../../accounts/useSpendCheck";
import { parseISODay, toISODay, happenedDayError, formatRecordDay } from "../../../shared/utils/dates";
import { saveWithoutWaiting } from "../../../shared/utils/saveWithoutWaiting";
import { useCurrencyConverter } from "../../../shared/hooks/useCurrencyConverter";
import { useMoneyAccounts } from "../../accounts/useMoneyAccounts";
import { expectedByAccount, storedCardName } from "../../accounts/accountsUtils";
import { accountFinishes } from "../../accounts/accountTones";
import { BankCard } from "../../accounts/BankCard";
import { EmptyCardsLine } from "../../accounts/EmptyCardsLine";
import { useEmptyCards } from "../../accounts/useEmptyCards";
import cardStyles from "../../accounts/css/BankCard.module.css";
import { WizardSteps } from "./WizardSteps";
import { useSaveTransfer } from "../hooks/useTransfers";
import { transferProblem, transferRecords } from "../transfers";
import { newDocId } from "../../../firebase/firestore";
import styles from "./css/TransactionWizard.module.css";
import { FORM_MODAL } from "../../../shared/components/formModal";
import { DialogFooter } from "../../../shared/components/DialogFooter";
import { RequiredMark } from "../../../shared/components/RequiredMark";
import { MoneyInput } from "../../../shared/components/MoneyInput";
import { useFormChanged } from "../../../shared/hooks/useFormChanged";
import { UnchangedHint } from "../../../shared/components/UnchangedHint";
import { asNumber } from "../../../shared/utils/sameValues";

/** A transfer as it stands, to correct it. */
export interface TransferDraft {
  id: string;
  from: string;
  to: string;
  amount: number;
  date: Date;
  /** What the lists call it: a card deleted since keeps its name there. */
  label: string;
  note?: string;
  /** When the pair was first written — kept on a correction. */
  createdAt?: Date;
}

const STEPS = ["from", "to", "amount", "review"] as const;
type Step = (typeof STEPS)[number];

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Moving money between two of your own accounts — 200 out of Revolut as cash,
 * 500 from Eurobank to Ethniki — in four steps: from, to, how much and when,
 * and the check, the only place Save is.
 *
 * It writes no income and no expense: the money changes account and the total
 * stays where it was (see `transfers.ts`). The check says so, and shows each
 * account before and after, from the same figures the next bank update starts
 * from.
 *
 * A dialog: the new-transaction dialog offers it as its third kind.
 */
export default function TransferWizard({
  initial,
  onClose,
  onBack,
}: {
  initial?: TransferDraft;
  onClose: () => void;
  /** Reached from the choice of kind: the first step goes back to it rather than cancelling. */
  onBack?: () => void;
}) {
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage ?? "en";
  const { format: formatCurrency, baseCurrency } = useCurrencyConverter();
  const { accounts, latest, transactions } = useMoneyAccounts();
  const save = useSaveTransfer();
  // What each account holds now — without this transfer, when it is being corrected.
  const holds = useMemo(
    () =>
      expectedByAccount(
        accounts,
        latest,
        initial ? transactions.filter((tx) => tx.transferId !== initial.id) : transactions,
      ),
    [accounts, latest, transactions, initial],
  );
  const finishes = useMemo(() => accountFinishes(accounts), [accounts]);
  const edit = !!initial;

  const [step, setStep] = useState<Step>(edit ? "review" : "from");
  const [from, setFrom] = useState(initial?.from ?? "");
  const [to, setTo] = useState(initial?.to ?? "");
  const [amount, setAmount] = useState(initial ? String(initial.amount) : "");
  const [date, setDate] = useState(toISODay(initial?.date ?? new Date()));
  const [note, setNote] = useState(initial?.note ?? "");
  const [tried, setTried] = useState(false);

  const value = parseFloat(amount);
  const day = parseISODay(date);
  // Money that moved: today or earlier — a corrected transfer may keep the day it had.
  const dateError = happenedDayError(date, new Date(), initial ? toISODay(initial.date) : undefined);
  // A correction keeps a card deleted since, until another is chosen: only the other side's balance moves.
  const gone = (id: string) => !!initial && !!id && !accounts.some((a) => a.id === id);
  const fromName = storedCardName(from, accounts, t);
  const toName = storedCardName(to, accounts, t);
  const empty = useEmptyCards({ leaves: step === "from", chosen: from, replaces: initial && { accountId: initial.from }, holds });
  const problem = transferProblem({ from, to, amount: value });
  const index = STEPS.indexOf(step);
  // «No change, no Save»: a correction that moves nothing writes nothing.
  const { unchanged } = useFormChanged(
    initial ? { from: initial.from, to: initial.to, amount: initial.amount, date: toISODay(initial.date), note: initial.note } : undefined,
    { from, to, amount: asNumber(amount), date, note },
  );

  const goTo = (target: Step) => {
    const at = STEPS.indexOf(target);
    // Forward only as far as what is filled in allows; back is always free.
    if (at > 0 && !from) return setStep("from");
    if (at > 1 && (!to || to === from)) return setStep("to");
    if (at > 2 && (problem || !day || dateError)) {
      setTried(true);
      return setStep("amount");
    }
    setStep(target);
  };

  const submit = () => {
    if (unchanged) return;
    // Anything missing sends the reader to the step that asks for it, saying what (R45).
    if (problem || !day || dateError || !fromName || !toName) return goTo("review");
    const records = transferRecords({
      id: initial?.id ?? newDocId("transactions"),
      from,
      to,
      amount: value,
      date: day,
      label: initial && from === initial.from && to === initial.to && (gone(from) || gone(to)) ? initial.label : `${fromName} → ${toName}`,
      note: note.trim() || undefined,
    });
    void saveWithoutWaiting(save, { records, createdAt: initial?.createdAt, storedDate: initial?.date }, () => toast.error(t("transactions.transfer.failed")));
    // Every new record says so in a toast.
    toast.success(t("transactions.transfer.savedToast"));
    // Its two halves land in the list: the one that appears is lit.
    celebrateSave({ kind: "new", collection: "transactions" });
    onClose();
  };

  const chooser = (selected: string, onPick: (id: string) => void, exclude?: string) => (
    <>
    {gone(selected) && <p className="small text-body-secondary mb-2">{t("accounts.keepsDeleted")}</p>}
    <div className={cardStyles.grid}>
      {accounts
        .filter((account) => account.id !== exclude)
        .map((account) => (
          <BankCard
            key={account.id}
            name={account.name}
            kind={account.kind}
            finish={finishes[account.id]}
            amount={holds[account.id] !== undefined ? formatCurrency(holds[account.id]) : undefined}
            selected={selected === account.id}
            onClick={() => onPick(account.id)}
            disabled={empty.shut(account.id)}
            label={holds[account.id] !== undefined ? `${account.name}, ${formatCurrency(holds[account.id])}` : account.name}
          />
        ))}
    </div>
    <EmptyCardsLine empty={empty} />
    </>
  );

  const before = (id: string) => holds[id];
  const moveText = (id: string, sign: 1 | -1) => {
    const now = before(id);
    if (now === undefined) return undefined;
    return `${formatCurrency(now)} → ${formatCurrency(round2(now + sign * (Number.isFinite(value) ? value : 0)))}`;
  };

  const rows: { step: Step; label: string; value: ReactNode }[] = [
    { step: "from", label: t("transactions.transfer.stepFrom"), value: fromName ? <>{fromName}{moveText(from, -1) && <small className="d-block text-body-secondary fw-normal">{moveText(from, -1)}</small>}</> : "—" },
    { step: "to", label: t("transactions.transfer.stepTo"), value: toName ? <>{toName}{moveText(to, 1) && <small className="d-block text-body-secondary fw-normal">{moveText(to, 1)}</small>}</> : "—" },
    { step: "amount", label: t("common.amount"), value: Number.isFinite(value) ? formatCurrency(round2(value)) : "—" },
    { step: "amount", label: t("common.date"), value: day ? formatRecordDay(day, lang) : "—" },
    ...(note.trim() ? [{ step: "amount" as Step, label: t("transactions.transfer.note"), value: note.trim() }] : []),
  ];

  // Moving money out of an account cannot take it below zero either (rule 22):
  // the shared check, in the shared words, instead of this screen's own hint.
  const spend = useSpendCheck(from, value, { day, replaces: initial && { ...initial, accountId: initial.from } });

  // ── The frame ──
  const title = t(edit ? "transactions.transfer.editTitle" : "transactions.transfer.title");
  // Back / Cancel on the left, the way forward on the right; a delete would go
  // first on the left with the rule between them (rule 15b, `DialogFooter`).
  // A transfer has none.
  const footer = (children: ReactNode, back?: ReactNode) => (
    <DialogFooter back={back}>
      {children}
    </DialogFooter>
  );
  const frame = (children: ReactNode) => (
    <Modal {...FORM_MODAL} isOpen toggle={onClose} centered scrollable>
      <ModalHeader toggle={onClose}>{title}</ModalHeader>
      {children}
    </Modal>
  );

  if (accounts.length < (initial && (gone(initial.from) || gone(initial.to)) ? 1 : 2)) {
    return frame(
      <>
        <ModalBody>
          <p className="mb-0">
            {t("transactions.transfer.needTwo")}{" "}
            <Link to="/accounts" onClick={onClose}>
              {t("transactions.transfer.goToBanks")}
            </Link>
          </p>
        </ModalBody>
        {footer(null, <ActionButton intent="cancel" onClick={onClose}>{t("common.close")}</ActionButton>)}
      </>,
    );
  }

  return frame(
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        if (step === "review") submit();
        else goTo(STEPS[index + 1]);
      }}
    >
      <ModalBody>
        <WizardSteps steps={STEPS} current={step} onGo={goTo} label={(s) => t(`transactions.transfer.step${s[0].toUpperCase()}${s.slice(1)}`)} open={edit} />
        <p className={styles.prompt}>
          {t(`transactions.transfer.ask${step[0].toUpperCase()}${step.slice(1)}`)}
          {(step === "from" || step === "to") && <RequiredMark />}
        </p>

        {step === "from" &&
          chooser(from, (id) => {
            setFrom(id);
            if (to === id) setTo("");
            setStep("to");
          })}

        {step === "to" &&
          chooser(
            to,
            (id) => {
              setTo(id);
              setStep("amount");
            },
            from,
          )}

        {step === "amount" && (
          <>
            <FormGroup>
              <Label for="transfer-amount" className="small fw-medium">
                {t("common.amount")}
                <RequiredMark />
              </Label>
              <MoneyInput id="transfer-amount" required min={0} autoFocus currency={baseCurrency} value={amount} invalid={(tried && problem === "amount") || spend.blocked} onChange={setAmount}>
                {problem === "amount" && <FormFeedback>{t("transactions.transfer.amountNeeded")}</FormFeedback>}
              </MoneyInput>
              <SpendNote check={spend} onLeave={onClose} />
            </FormGroup>
            <FormGroup>
              <Label for="transfer-date" className="small fw-medium">
                {t("common.date")}
                <RequiredMark />
              </Label>
              <DateField id="transfer-date" happened value={date} onChange={setDate} invalid={tried && (!!dateError || !day)} />
              {tried && (dateError || !day) && <div className="invalid-feedback d-block">{t(dateError ?? "validation.dateRequired")}</div>}
            </FormGroup>
            <FormGroup className="mb-0">
              <Label for="transfer-note" className="small fw-medium">
                {t("transactions.transfer.note")}
              </Label>
              <Input id="transfer-note" value={note} maxLength={80} placeholder={t("transactions.transfer.notePlaceholder")} onChange={(e) => setNote(e.target.value)} />
            </FormGroup>
          </>
        )}

        {step === "review" && (
          <>
            <div className={styles.reviewRows}>
              {rows.map((row) => (
                <button key={row.label} type="button" onClick={() => goTo(row.step)}>
                  <span>{row.label}</span>
                  <strong>{row.value}</strong>
                </button>
              ))}
            </div>
            <p className="small text-body-secondary mt-3 mb-0">{t("transactions.transfer.neither")}</p>
            <SpendNote check={spend} onLeave={onClose} />
          </>
        )}
      </ModalBody>

      {footer(
        step === "review" ? (
          <div className="d-flex align-items-center gap-2">
            <UnchangedHint show={unchanged} />
            <ActionButton intent="save" type="submit" disabled={unchanged || spend.blocked}>
              {t("transactions.confirmAndSave")}
            </ActionButton>
          </div>
        ) : step === "amount" ? (
          // An amount the «from» account cannot carry does not reach the review (rule 22).
          <ActionButton intent="next" type="submit" disabled={spend.blocked}>
            {t("common.next")} ›
          </ActionButton>
        ) : null,
        step === "from" ? (
          onBack ? (
            <ActionButton intent="back" type="button" onClick={onBack}>
              ‹ {t("common.back")}
            </ActionButton>
          ) : (
            <ActionButton intent="cancel" type="button" onClick={onClose}>
              {t("common.cancel")}
            </ActionButton>
          )
        ) : (
          <ActionButton intent="back" type="button" onClick={() => setStep(STEPS[index - 1])}>
            ‹ {t("common.back")}
          </ActionButton>
        ),
      )}
    </form>,
  );
}
