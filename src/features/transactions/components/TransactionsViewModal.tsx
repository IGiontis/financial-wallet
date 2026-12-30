import { useContext } from "react";
import { Modal, ModalHeader, ModalBody } from "reactstrap";
import { QueryClientContext } from "@tanstack/react-query";
import { FiEdit2 } from "react-icons/fi";
import { useTranslation } from "react-i18next";
import type { BillWithStatus, Category, DebtWithStatus, InvestmentGoal, Transaction } from "../../../shared/types/IndexTypes";
import { ActionButton } from "../../../shared/buttons";
import { DeleteButton } from "../../../shared/components/DeleteButton";
import { DialogFooter } from "../../../shared/components/DialogFooter";
import { moneyToneHead } from "../../../shared/components/formModal";
import { useAuth } from "../../../shared/hooks/useAuth";
import { useCurrencyConverter } from "../../../shared/hooks/useCurrencyConverter";
import { categoryLabel, findCategory } from "../../../shared/utils/categories";
import { firestoreToDate, formatDayShortTime, formatMonthYearShort, formatTime, formatWeekdayDayYear, sameDay } from "../../../shared/utils/dates";
import { goalPaid, isDebtTransfer, isGoalWithdrawal } from "../../../shared/utils/moneyModel";
import type { Tone } from "../../../shared/utils/tone";
import { intlLocale } from "../../../i18n";
import { useAccountList } from "../../accounts/useMoneyAccounts";
import { mainAccount, storedCardName } from "../../accounts/accountsUtils";
import { billKeys } from "../../bills/billCache";
import { periodCount, periodsLabel, settledSpans } from "../../bills/billPeriodText";
import { isSavingsGoal } from "../../budget/goalKinds";
import { debtKeys } from "../../debts/useDebts";
import { investmentKeys } from "../../budget/useInvestments";
import { fuelFacts } from "../fuelFacts";
import { shownUnitPrice } from "../fuelPrice";
import { isFullyLocked, recordLock } from "../linkedRecords";
import { repaymentParts, yearWithName } from "../recordFacts";
import { transferOf } from "../transfers";
import type { LockState } from "../hooks/useRecordLocks";
import { LockNote } from "./LockNote";
import { TransactionReviewBody, type Fact, type Tied } from "./TransactionReviewBody";
import { round2 } from "../../../shared/utils/rounding";

interface Props {
  transaction: Transaction;
  /** Every record, for what the same name adds up to this year. */
  records?: readonly Transaction[];
  categories: Category[];
  formatCurrency: (n: number) => string;
  onClose: () => void;
  /** Where the phone list's records are changed and deleted — the list itself only opens them. */
  onEdit?: () => void;
  onDelete?: () => void;
  /** Half of a linked set? See `useRecordLocks`. Without it, only what the record itself says is known. */
  lock?: LockState;
}

const NO_RECORDS: readonly Transaction[] = [];

export default function TransactionViewModal({ transaction: tx, records = NO_RECORDS, categories, formatCurrency, onClose, onEdit, onDelete, lock }: Props) {
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage ?? "en";
  const { displayCurrency, convert } = useCurrencyConverter();
  const { currentUser } = useAuth();
  const accounts = useAccountList();
  // The context, not `useQueryClient()`: the sheet is also drawn with no data layer around it, where it has nothing to look in.
  const cache = useContext(QueryClientContext);
  const uid = currentUser?.uid ?? "";
  const bills = cache?.getQueryData<BillWithStatus[]>(billKeys.all(uid));
  const goals = cache?.getQueryData<InvestmentGoal[]>(investmentKeys.goals(uid));

  const isGoal = !!tx.isGoalTransaction;
  const isInvestment = !!tx.isInvestmentTransaction && !isGoal;
  const withdrawal = tx.contributionType === "withdrawal";
  const loan = isDebtTransfer(tx);
  const transfer = !!tx.transferId;
  // Money out of a goal is not money in: no sign, no green.
  const freed = isGoalWithdrawal(tx);
  const comesIn = isGoal || isInvestment ? withdrawal : tx.type === "income";

  const tone: Tone | undefined = isGoal ? "goal" : isInvestment ? "invest" : loan || transfer ? undefined : comesIn ? "income" : "expense";
  const title = isGoal
    ? t(withdrawal ? "transactions.view.goalOut" : "transactions.view.goalIn")
    : isInvestment
      ? t(withdrawal ? "transactions.view.investOut" : "transactions.view.investIn")
      : loan
        ? t("transactions.loanMove")
        : transfer
          ? t("transactions.transfer.title")
          : t(comesIn ? "transactions.income" : "transactions.expense");

  const category = findCategory(categories, tx.categoryId);
  const icon = isGoal ? "🎯" : isInvestment ? "📈" : (category?.icon ?? "");
  // A goal's, an investment's, a loan's and a transfer's category only says again what the title does.
  const meta = isGoal || isInvestment || loan || transfer ? undefined : categoryLabel(category?.name, t);

  const lockState: LockState = lock ?? { lock: recordLock(tx, new Map(), cache?.getQueryData<DebtWithStatus[]>(debtKeys.all(uid))), pending: false };
  const noEdit = isFullyLocked(lockState.lock) || lockState.pending;
  // A covered expense keeps its payee and notes editable; it is deleted only with its debt.
  const noDelete = noEdit || lockState.lock?.kind === "covered";

  const day = firestoreToDate(tx.date);
  const facts: Fact[] = [{ label: t("common.date"), value: formatWeekdayDayYear(day, lang) }];
  // A record's date is a day, not a moment: the clock is when it was written down, with its day when that was another one.
  const created = tx.createdAt ? firestoreToDate(tx.createdAt) : undefined;
  if (created && !Number.isNaN(created.getTime())) {
    facts.push({ label: t("transactions.view.recorded"), value: sameDay(created, day) ? formatTime(created, lang) : formatDayShortTime(created, lang) });
  }
  const parts = repaymentParts(tx, records);
  if (parts) {
    facts.push(
      { label: t(parts.other.part === "interest" ? "transactions.view.interest" : "transactions.view.principal"), value: formatCurrency(parts.other.amount) },
      { label: t("transactions.view.wholeRepayment"), value: formatCurrency(parts.whole) },
    );
  }

  // Its card (said deleted when it is), or the main account when none was named — where every figure counts it.
  const main = mainAccount(accounts);
  const cardOf = (record: Transaction) => storedCardName(record.accountId, accounts, t) ?? (main && t("transactions.view.mainCard", { name: main.name }));
  const account = cardOf(tx);
  const pair = transfer ? transferOf([...records], tx.transferId!) : undefined;
  if (account && pair?.out && pair.in) {
    facts.push({ label: t("transactions.transfer.stepFrom"), value: cardOf(pair.out)! }, { label: t("transactions.transfer.stepTo"), value: cardOf(pair.in)! });
  } else if (account) {
    // A goal's money kept in your own bank never left it; handed to someone (`heldBy`), it did.
    if (isGoal && tx.heldBy) facts.push(withdrawal ? { label: t("transactions.view.returnedInto"), value: `${tx.heldBy} → ${account}` } : { label: t("transactions.view.givenFrom"), value: `${account} → ${tx.heldBy}` });
    else facts.push({ label: t(isGoal ? "goalWizard.rowHeldIn" : comesIn ? "transactions.view.into" : "transactions.view.outOf"), value: account });
  }

  // Where a goal's money went besides an expense: a repayment, another goal, an investment (`goalElsewhere.ts`).
  if (tx.fromGoalId && (tx.debtId || tx.goalId)) facts.push({ label: t("transactions.view.fromGoal"), value: tx.fromGoalName ?? "" });
  // Paid by a goal, the box above names the goal: its bill is said here.
  if (goalPaid(tx) > 0 && tx.billId) facts.push({ label: t("transactions.view.forBill"), value: bills?.find((b) => b.id === tx.billId)?.name ?? tx.description });

  /** The months a bill's payment is for — several when it was a clearing one. */
  const billMonths = () => {
    const bill = bills?.find((b) => b.payments.some((p) => p.transactionId === tx.id));
    const payments = bill?.payments ?? [];
    const payment = payments.find((p) => p.transactionId === tx.id);
    if (!bill || !payment) return undefined;
    if (payment.together && payment.covers?.length) return `${periodCount(bill, 1 + payment.covers.length, t)}: ${periodsLabel(bill.frequency, settledSpans(bill, payment, payments), t, lang)}`;
    const monthOf = (key: string) => (/^\d{4}-\d{2}$/.test(key) ? formatMonthYearShort(new Date(`${key}-01T00:00:00`), lang) : undefined);
    if (!payment.covers?.length) {
      const month = monthOf(payment.periodKey);
      return month && t("transactions.view.forMonth", { month });
    }
    const keys = [payment.periodKey, ...payments.filter((p) => p.coveredBy === payment.id).map((p) => p.periodKey)].sort();
    const span = [...new Set([keys[0], keys[keys.length - 1]])].map((k) => monthOf(k) ?? k).join(" – ");
    return t("bills.clear.boxValue", { count: 1 + payment.covers.length, span });
  };

  /** Where a goal is shown; nowhere once it is deleted. */
  const goalLink = (id: string | undefined): Pick<Tied, "to" | "state"> => {
    const goal = goals?.find((g) => g.id === id);
    if (!id || (goals && !goal)) return {};
    return { to: (goal ? isSavingsGoal(goal) : !isInvestment) ? "/goals" : "/investments", state: { goal: id } };
  };

  const tied = ((): Tied | undefined => {
    const held = lockState.lock;
    if (held?.kind === "debt" || held?.kind === "covered") {
      const why = held.kind === "debt" ? t("transactions.view.onlyFromDebts") : t(held.payeeLocked ? "transactions.view.coveredNotesOnly" : "transactions.view.covered");
      return { title: held.person ? t("transactions.view.debt", { name: held.person }) : t("transactions.view.debtPlain"), why, to: "/debts", state: held.person ? { person: held.person } : undefined };
    }
    if (held?.kind === "business") return { title: t("nav.business"), why: t("transactions.businessLocked"), to: "/business" };
    if (held?.kind === "goalPaid") {
      const paid = goalPaid(tx);
      const own = round2(tx.amount - paid);
      const why = own > 0 ? t("transactions.view.goalPaidPart", { paid: formatCurrency(paid), own: formatCurrency(own) }) : t("transactions.view.goalPaidAll");
      return { title: t("transactions.view.goal", { name: held.goal }), why, tone: "goal", ...goalLink(tx.fromGoalId) };
    }
    if (held?.kind === "goal") return { title: t(isGoal ? "transactions.view.onlyFromGoals" : "transactions.view.onlyFromInvestments"), tone: isGoal ? "goal" : undefined, ...goalLink(tx.goalId) };
    // Spent on a goal whose money paid none of it.
    if (tx.fromGoalId) return { title: t("transactions.view.goal", { name: tx.fromGoalName }), why: t("transactions.view.goalPaidNone"), tone: "goal", ...goalLink(tx.fromGoalId) };
    if (tx.billId) {
      const bill = bills?.find((b) => b.id === tx.billId);
      if (bills && !bill) return undefined;
      return { title: t("transactions.view.bill", { name: bill?.name ?? tx.description }), why: billMonths(), to: "/bills", state: { bill: tx.billId } };
    }
    return undefined;
  })();

  const year = yearWithName(tx, records);

  return (
    <Modal isOpen toggle={onClose} centered size="md">
      <ModalHeader className={moneyToneHead(tone)} toggle={onClose}>
        {title}
      </ModalHeader>
      <ModalBody>
        <TransactionReviewBody
          icon={icon}
          name={tx.description}
          meta={meta}
          tone={tone}
          amount={`${freed ? "" : comesIn ? "+" : "−"}${formatCurrency(tx.amount)}`}
          tied={tied}
          onLeave={onClose}
          facts={facts}
          fuel={fuelFacts(tx.metadata && { ...tx.metadata, pricePerUnit: shownUnitPrice(tx.metadata, convert) }, tx.description, t, displayCurrency, intlLocale(lang))}
          notes={tx.notes}
          foot={
            year && {
              label: year.year === new Date().getFullYear() ? t("transactions.view.thisYear", { name: tx.description }) : t("transactions.view.inYear", { name: tx.description, year: year.year }),
              value: t("transactions.view.times", { count: year.count, amount: formatCurrency(year.total) }),
            }
          }
        />
        {lockState.pending && <LockNote state={lockState} />}
      </ModalBody>
      {(onEdit || onDelete) && (
        <DialogFooter remove={onDelete ? <DeleteButton opensConfirm onClick={onDelete} disabled={noDelete} /> : undefined}>
          {onEdit && (
            <ActionButton intent="confirm" onClick={onEdit} disabled={noEdit}>
              <FiEdit2 size={14} className="me-1" aria-hidden />
              {t("common.edit")}
            </ActionButton>
          )}
        </DialogFooter>
      )}
    </Modal>
  );
}
