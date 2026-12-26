import { useMemo, useState } from "react";
import { Alert, FormFeedback, FormGroup, InputGroupText, Label, Modal, ModalBody, ModalHeader } from "reactstrap";
import { useTranslation } from "react-i18next";
import { toast } from "react-toastify";
import { ActionButton } from "../../shared/buttons";
import { ChoiceTiles, type ChoiceTile } from "../../shared/components/ChoiceTiles";
import { DateField } from "../../shared/components/DateField";
import { DialogFooter } from "../../shared/components/DialogFooter";
import { CheckLines, FormCheck, type CheckRow } from "../../shared/components/FormCheck";
import { FORM_MODAL, moneyToneHead } from "../../shared/components/formModal";
import { MoneyInput } from "../../shared/components/MoneyInput";
import { RequiredMark } from "../../shared/components/RequiredMark";
import wiz from "../../shared/css/Wizard.module.css";
import { celebrateSave } from "../../shared/feedback/saveFeedback";
import { useCurrencyConverter } from "../../shared/hooks/useCurrencyConverter";
import { useRunOnce } from "../../shared/hooks/useRunOnce";
import { useStepTried } from "../../shared/hooks/useStepTried";
import type { DebtWithStatus } from "../../shared/types/IndexTypes";
import { DEBT_CATEGORY_ID, VIRTUAL_CATEGORIES } from "../../shared/utils/categories";
import { firestoreToDate, formatDay, happenedDayError, parseISODay, todayISO } from "../../shared/utils/dates";
import { saveWithoutWaiting } from "../../shared/utils/saveWithoutWaiting";
import AccountPicker from "../accounts/AccountPicker";
import { accountMissing, chosenAccount } from "../accounts/accountsUtils";
import { SpendNote } from "../accounts/SpendNote";
import { gapNewId, useSaveGapRecords } from "../accounts/useGapRecords";
import { useAccountList } from "../accounts/useMoneyAccounts";
import { useSpendCheck } from "../accounts/useSpendCheck";
import { WizardSteps } from "../transactions/components/WizardSteps";
import { debtName } from "./debtsUtils";
import { payManyWrites, splitPayment, type DebtShare } from "./payMany";
import styles from "./css/DebtsPage.module.css";

const ALL_STEPS = ["card", "amount", "split", "review"] as const;
type Step = (typeof ALL_STEPS)[number];

/**
 * One payment over several debts to the same person or bank: from where, how much and when, where it goes — smallest
 * debt first, a tap leaves one out — and the check. Saved as an ordinary repayment on each debt, all in one batch.
 */
export default function PayManyWizard({
  person,
  debts,
  formatCurrency,
  onClose,
}: {
  person: string;
  /** In the order they are filled (`payableTogether`). */
  debts: DebtWithStatus[];
  formatCurrency: (n: number) => string;
  onClose: () => void;
}) {
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage ?? "en";
  const { baseCurrency } = useCurrencyConverter();
  const accounts = useAccountList();
  const save = useSaveGapRecords();
  // With no card or cash at all there is nothing to ask first.
  const steps: readonly Step[] = accounts.length > 0 ? ALL_STEPS : ALL_STEPS.slice(1);

  const [step, setStep] = useState<Step>(steps[0]);
  const [account, setAccount] = useState("");
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(todayISO);
  const [out, setOut] = useState<readonly string[]>([]);
  const { tried, mark } = useStepTried<Step>();
  // One id per debt for as long as the dialog is open: a second press would write the same repayments, never new ones.
  const [ids] = useState(() => new Map(debts.map((debt) => [debt.id, gapNewId("debtPayments")])));

  const value = parseFloat(amount);
  const amountOk = Number.isFinite(value) && value >= 0.01;
  const when = parseISODay(date);
  const dateError = happenedDayError(date) ?? (when ? undefined : "validation.dateRequired");
  // A day still to come is said at once, a missing one after «Επόμενο».
  const dateShown = when || tried("amount") ? dateError : undefined;
  const from = chosenAccount(accounts, account);
  const spend = useSpendCheck(from || undefined, value, { day: when });
  const whole = useMemo(() => splitPayment(debts, value), [debts, value]);
  const split = useMemo(() => splitPayment(debts, value, new Set(out)), [debts, value, out]);
  const index = steps.indexOf(step);

  /** Why a step cannot be left yet; each says it in its own words. */
  const blocks = (at: Step) =>
    at === "card" ? accountMissing(accounts, account) : at === "amount" ? !amountOk || !!dateError || whole.over > 0 || spend.blocked : at === "split" ? split.over > 0 : false;
  const goTo = (target: Step) => {
    const stop = steps.slice(0, steps.indexOf(target)).find(blocks);
    if (stop) mark(stop);
    setStep(stop ?? target);
  };

  const [run, working] = useRunOnce();
  const close = () => {
    if (!working) onClose();
  };
  const submit = () =>
    void run(() => {
      if (!when || steps.some(blocks)) return goTo("review");
      const given = split.shares.filter((share) => share.paid > 0);
      const writes = payManyWrites(given, { date: when, accountId: from }, (debtId) => ids.get(debtId)!);
      void saveWithoutWaiting(save, writes, () => toast.error(t("debts.saveFailed")), given.map(({ debt }) => ["debts", debt.id] as const));
      // The one that lights: the debt still on the page, or the last one paid off.
      celebrateSave({ kind: "new", collection: "debts", id: given[given.length - 1].debt.id, milestone: split.closed > 0 });
      const paid = formatCurrency(split.paid);
      toast.success(split.closed > 0 ? t("toasts.repaymentManySettled", { count: split.closed, amount: paid }) : t("toasts.repaymentSaved", { amount: paid }));
      onClose();
    });

  /** The debt's own name; one with none is told apart by its day. */
  const nameOf = (debt: DebtWithStatus) => (debt.label?.trim() ? debt.label : `${debtName(debt, t)} · ${formatDay(firestoreToDate(debt.date), lang)}`);
  const afterOf = ({ out: isOut, paid, left, closes }: DebtShare) =>
    isOut ? t("debts.payMany.leftOut") : closes ? t("debts.payMany.closes") : paid > 0 ? t("debts.wizard.remains", { amount: formatCurrency(left) }) : t("debts.payMany.notReached");
  const tiles = split.shares.map((share): ChoiceTile<string> => ({
    key: share.debt.id,
    title: nameOf(share.debt),
    hint: t("debts.payMany.owes", { amount: formatCurrency(share.debt.remaining) }),
    side: formatCurrency(share.paid),
    sideHint: afterOf(share),
    sideTone: share.closes ? "income" : undefined,
  }));
  const result = `${t("debts.payMany.closed", { count: split.closed, all: debts.length })} ${t("debts.payMany.after", { amount: formatCurrency(split.owedAfter), before: formatCurrency(split.owedBefore) })}`;

  const cardName = accounts.find((a) => a.id === from)?.name;
  const rows: CheckRow<Step>[] = [
    ...(cardName ? [{ step: "card" as const, title: cardName, sub: t("debts.paidFrom") }] : []),
    { step: "amount", title: when ? formatDay(when, lang) : "—", sub: t("debts.when") },
  ];

  return (
    <Modal {...FORM_MODAL} isOpen toggle={close} keyboard={!working} centered scrollable>
      <ModalHeader className={moneyToneHead("expense")} toggle={working ? undefined : close}>
        {t("debts.wizard.titleOut")} · {person}
        <span className={styles.wizSub}>{t("debts.payMany.subtitle", { amount: formatCurrency(whole.owedBefore), all: debts.length })}</span>
      </ModalHeader>
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          if (step === "review") submit();
          else goTo(steps[index + 1]);
        }}
      >
        <ModalBody>
          <WizardSteps steps={steps} current={step} onGo={goTo} label={(s) => t(`debts.payMany.step_${s}`)} large />

          {step === "card" && (
            <>
              <div className="fw-semibold mb-3" style={{ fontSize: "var(--fs-lead)" }}>
                {t("debts.payMany.askCard")}
                <RequiredMark />
              </div>
              <AccountPicker value={account} onChoose={setAccount} income={false} invalid={tried("card")} />
            </>
          )}

          {step === "amount" && (
            <>
              <FormGroup>
                <Label for="pay-many-amount" className="small fw-medium">
                  {t("debts.payMany.askAmount")}
                  <RequiredMark />
                </Label>
                {/* A debt is kept in the base currency; the amount is typed in it. */}
                <MoneyInput id="pay-many-amount" required autoFocus currency={baseCurrency} value={amount} invalid={(tried("amount") && !amountOk) || whole.over > 0 || spend.blocked} onChange={setAmount}>
                  <InputGroupText>{t("debts.of", { amount: formatCurrency(whole.owedBefore) })}</InputGroupText>
                  {!amountOk ? <FormFeedback>{t("debts.wizard.amountNeeded")}</FormFeedback> : whole.over > 0 && <FormFeedback>{t("debts.payMany.overAll", { amount: formatCurrency(whole.over) })}</FormFeedback>}
                </MoneyInput>
                <SpendNote check={spend} onLeave={onClose} />
              </FormGroup>
              <FormGroup className="mb-0">
                <Label for="pay-many-date" className="small fw-medium">
                  {t("debts.when")}
                  <RequiredMark />
                </Label>
                <DateField id="pay-many-date" happened value={date} onChange={setDate} invalid={!!dateShown} />
                {dateShown && <div className="invalid-feedback d-block">{t(dateShown)}</div>}
              </FormGroup>
            </>
          )}

          {step === "split" && (
            <>
              <div className="fw-semibold mb-3" style={{ fontSize: "var(--fs-lead)" }}>
                {t("debts.payMany.askSplit")}
              </div>
              <ChoiceTiles
                label={t("debts.payMany.step_split")}
                choices={tiles}
                values={debts.filter((debt) => !out.includes(debt.id)).map((debt) => debt.id)}
                onPick={(id) => setOut((ids) => (ids.includes(id) ? ids.filter((it) => it !== id) : [...ids, id]))}
              />
              <div className="mt-2" aria-live="polite">
                {split.over > 0 ? (
                  <Alert color="danger" className="small py-2 mb-0">
                    {t("debts.payMany.over", { amount: formatCurrency(split.over) })}
                  </Alert>
                ) : (
                  <div className={wiz.wizNote}>{result}</div>
                )}
              </div>
            </>
          )}

          {step === "review" && (
            <FormCheck
              icon={VIRTUAL_CATEGORIES[DEBT_CATEGORY_ID].icon}
              title={person}
              figure={formatCurrency(split.paid)}
              line={t("debts.wizard.titleOut")}
              rows={rows}
              onGo={goTo}
              without={split.shares.filter((share) => share.out).map((share) => `«${nameOf(share.debt)}»`)}
            >
              <CheckLines
                title={t("debts.payMany.step_split")}
                onGo={() => goTo("split")}
                lines={[
                  ...split.shares.filter((share) => share.paid > 0).map((share) => ({ label: nameOf(share.debt), value: formatCurrency(share.paid), sub: afterOf(share) })),
                  { label: cardName ? t("debts.payMany.leaves", { name: cardName }) : t("common.total"), value: formatCurrency(split.paid), total: true, tone: "expense" },
                ]}
              />
              <div className={wiz.wizNote}>{result}</div>
            </FormCheck>
          )}
        </ModalBody>

        <DialogFooter
          back={
            index === 0 ? (
              <ActionButton intent="cancel" type="button" onClick={onClose}>
                {t("common.cancel")}
              </ActionButton>
            ) : (
              <ActionButton intent="back" type="button" onClick={() => setStep(steps[index - 1])} disabled={working}>
                ‹ {t("common.back")}
              </ActionButton>
            )
          }
        >
          {step === "review" ? (
            <ActionButton intent="save" type="submit" disabled={working} aria-busy={working || undefined}>
              {working ? t("common.saving") : t("common.save")}
            </ActionButton>
          ) : (
            <ActionButton intent="next" type="submit">
              {t("common.next")} ›
            </ActionButton>
          )}
        </DialogFooter>
      </form>
    </Modal>
  );
}
