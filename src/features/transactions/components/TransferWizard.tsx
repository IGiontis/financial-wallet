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
import { cardMoveLine, expectedByAccount, storedCardName } from "../../accounts/accountsUtils";
import { accountFinishes } from "../../accounts/accountTones";
import { BankCard } from "../../accounts/BankCard";
import { EmptyCardsLine } from "../../accounts/EmptyCardsLine";
import { useEmptyCards } from "../../accounts/useEmptyCards";
import cardStyles from "../../accounts/css/BankCard.module.css";
import { WizardSteps } from "./WizardSteps";
import { useSaveTransfer } from "../hooks/useTransfers";
import type { Transaction } from "../../../shared/types/IndexTypes";
import { transferProblem, transferRecords } from "../transfers";
import { newDocId } from "../../../firebase/firestore";
import styles from "./css/TransactionWizard.module.css";
import { FormCheck, type CheckRow } from "../../../shared/components/FormCheck";
import { changedAnswers, type Answer } from "../../../shared/utils/changedAnswers";
import { TRANSFER_CATEGORY_ID, VIRTUAL_CATEGORIES } from "../../../shared/utils/categories";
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
  /** See `TransferInput.inReading`. */
  inReading?: boolean;
}

const STEPS = ["from", "to", "amount", "review"] as const;
type Step = (typeof STEPS)[number];

/** What the steps ask, as it is compared and said. */
interface Typed {
  from: string;
  to: string;
  amount?: number;
  date: string;
  note?: string;
}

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
  const shows = useMemo(() => expectedByAccount(accounts, latest, transactions), [accounts, latest, transactions]);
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
  const opened: Typed | undefined = initial && { from: initial.from, to: initial.to, amount: initial.amount, date: toISODay(initial.date), note: initial.note };
  const typed: Typed = { from, to, amount: asNumber(amount), date, note };
  const { unchanged } = useFormChanged(opened, typed);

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
      inReading: initial?.inReading,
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

  /** Before: what the card shows today, a corrected transfer included. After: with the pair as it is about to be stored. */
  const moveText = (id: string) => {
    const now = shows[id];
    if (now === undefined || problem || !day) return undefined;
    if (unchanged) return formatCurrency(now);
    const pair = transferRecords({ id: initial?.id ?? "", from, to, amount: value, date: day, label: "", inReading: initial?.inReading }).map((half) => ({ ...half, createdAt: initial?.createdAt }) as Transaction);
    const after = expectedByAccount(accounts, latest, [...transactions.filter((tx) => !initial || tx.transferId !== initial.id), ...pair])[id];
    const { value: moved, sub } = cardMoveLine(now, after, formatCurrency, t);
    return sub ? `${moved}\n${sub}` : moved;
  };

  const dayText = (iso: string) => {
    const at = parseISODay(iso);
    return at ? formatRecordDay(at, lang) : "—";
  };
  const side = (key: "stepFrom" | "stepTo", id: string) => [t(`transactions.transfer.${key}`), moveText(id)].filter(Boolean).join(" · ");
  const rows: CheckRow<Step>[] = [
    { step: "from", title: fromName ?? "—", sub: side("stepFrom", from) },
    { step: "to", title: toName ?? "—", sub: side("stepTo", to) },
    { step: "amount", title: dayText(date), sub: t("common.date") },
    ...(note.trim() ? [{ step: "amount" as const, title: note.trim(), sub: t("common.notes") }] : []),
  ];
  const cardAnswer = (key: "from" | "to", label: string): Answer<Typed> => ({ label, of: (v) => v[key], say: (v) => storedCardName(v[key], accounts, t) ?? "" });
  const answers: Answer<Typed>[] = [
    cardAnswer("from", t("transactions.transfer.stepFrom")),
    cardAnswer("to", t("transactions.transfer.stepTo")),
    { label: t("common.amount"), of: (v) => v.amount, say: (v) => formatCurrency(round2(v.amount ?? 0)) },
    { label: t("common.date"), of: (v) => v.date, say: (v) => dayText(v.date) },
    { label: t("common.notes"), of: (v) => v.note, say: (v) => v.note ?? "" },
  ];

  // Moving money out of an account cannot take it below zero either (rule 22):
  // the shared check, in the shared words, instead of this screen's own hint.
  const spend = useSpendCheck(from, value, { day, replaces: initial && { ...initial, accountId: initial.from } });

  // ── The frame ──
  const title = t(edit ? "transactions.transfer.editTitle" : "transactions.transfer.title");
  const frame = (children: ReactNode) => (
    <Modal {...FORM_MODAL} isOpen toggle={onClose} centered scrollable>
      <ModalHeader toggle={onClose}>{title}</ModalHeader>
      {children}
    </Modal>
  );

  if (accounts.length < (initial && (gone(initial.from) || gone(initial.to)) ? 1 : 2)) {
    return frame(
      <ModalBody>
        <p className="mb-0">
          {t("transactions.transfer.needTwo")}{" "}
          <Link to="/accounts" onClick={onClose}>
            {t("transactions.transfer.goToBanks")}
          </Link>
        </p>
      </ModalBody>,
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
        {step !== "review" && (
          <p className={styles.prompt}>
            {t(`transactions.transfer.ask${step[0].toUpperCase()}${step.slice(1)}`)}
            {(step === "from" || step === "to") && <RequiredMark />}
          </p>
        )}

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
          <FormCheck
            icon={VIRTUAL_CATEGORIES[TRANSFER_CATEGORY_ID].icon}
            title={`${fromName ?? "—"} → ${toName ?? "—"}`}
            figure={Number.isFinite(value) ? formatCurrency(round2(value)) : "—"}
            line={t("transactions.transfer.title")}
            changes={changedAnswers(opened, typed, answers)}
            warning={<SpendNote check={spend} onLeave={onClose} />}
            rows={rows}
            onGo={goTo}
            without={note.trim() ? [] : [t("check.no.notes")]}
          >
            <p className="small text-body-secondary mb-0">{t("transactions.transfer.neither")}</p>
          </FormCheck>
        )}
      </ModalBody>

      <DialogFooter
        back={
          step !== "from" || onBack ? (
            <ActionButton intent="back" type="button" onClick={step === "from" ? onBack : () => setStep(STEPS[index - 1])}>
              ‹ {t("common.back")}
            </ActionButton>
          ) : (
            <ActionButton intent="cancel" type="button" onClick={onClose}>
              {t("common.cancel")}
            </ActionButton>
          )
        }
      >
        {step === "review" ? (
          <>
            <UnchangedHint show={unchanged} />
            <ActionButton intent="save" type="submit" disabled={unchanged || spend.blocked}>
              {t("transactions.confirmAndSave")}
            </ActionButton>
          </>
        ) : (
          // An amount the «from» account cannot carry does not reach the review (rule 22).
          step === "amount" && (
            <ActionButton intent="next" type="submit" disabled={spend.blocked}>
              {t("common.next")} ›
            </ActionButton>
          )
        )}
      </DialogFooter>
    </form>,
  );
}
