import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { FiLock } from "react-icons/fi";
import { Modal, ModalBody, ModalHeader } from "reactstrap";
import { toast } from "react-toastify";
import { toastDeleted } from "../../../shared/feedback/toastDeleted";
import type { InvestmentContribution, InvestmentGoalWithStats } from "../../../shared/types/IndexTypes";
import { DeleteButton } from "../../../shared/components/DeleteButton";
import { DialogFooter } from "../../../shared/components/DialogFooter";
import { CheckLines, type CheckLine } from "../../../shared/components/FormCheck";
import { RecordTop } from "../../../shared/components/RecordTop";
import { useCurrencyConverter } from "../../../shared/hooks/useCurrencyConverter";
import { useOfflineGuard } from "../../../shared/hooks/useOfflineGuard";
import { answerOrLetGo } from "../../../shared/utils/pendingRecords";
import { round2 } from "../../../shared/utils/rounding";
import { mainAccount, storedCardName } from "../../accounts/accountsUtils";
import { useMoneyAccounts } from "../../accounts/useMoneyAccounts";
import { ConfirmSheet } from "../../incomes/components/ConfirmSheet";
import { depositStays } from "../depositDelete";
import { collected, recordsDeletion } from "../goalHolding";
import { isSavingsGoal } from "../goalKinds";
import { mirrorOf } from "../goalSpending";
import { useDeleteContribution, useInvestmentGoals } from "../useInvestments";
import { deletionLines } from "./deletionLines";
import { formatDate, toDate } from "./goalDisplay";

/**
 * One deposit of a goal or an investment, from its history: what it was and, asked first with what it changes, its
 * delete. One that cannot go by itself says why (`depositStays`). Its amount is not edited.
 */
export function DepositWindow({ deposit, goal, all, onClose }: { deposit: InvestmentContribution; goal: InvestmentGoalWithStats; /** Every deposit and withdrawal of it. */ all: InvestmentContribution[]; onClose: () => void }) {
  const { t } = useTranslation();
  const { format } = useCurrencyConverter();
  const { accounts, latest, transactions, isLoading } = useMoneyAccounts();
  const { data: goals = [] } = useInvestmentGoals({ fetch: false });
  const deleteGuard = useOfflineGuard("delete");
  const remove = useDeleteContribution();
  const [asking, setAsking] = useState(false);

  const savings = isSavingsGoal(goal);
  const stays = useMemo(() => depositStays(deposit, goal, goals, transactions, all), [deposit, goal, goals, transactions, all]);
  const twin = useMemo(() => mirrorOf(deposit, transactions), [deposit, transactions]);
  const why = stays && t(`depositDelete.stays.${stays.why}`, { ...stays, ...(stays.why === "used" ? { left: format(stays.left) } : {}), context: savings ? undefined : "invest" });

  if (asking) {
    const { cards, spendable } = recordsDeletion((tx) => tx.id === twin?.id, accounts, latest, transactions);
    const short = goal.status === "completed" && collected(goal) - deposit.amount < (goal.targetAmount ?? 0) - 0.005;
    const lines: CheckLine[] = [
      { label: goal.name, value: `${format(goal.totalSaved)} → ${format(round2(goal.totalSaved - deposit.amount))}` },
      ...deletionLines(cards, accounts, format, t),
      ...(spendable && spendable.before !== spendable.after ? [{ label: t("goalDelete.spendable"), value: `${format(spendable.before)} → ${format(spendable.after)}` }] : []),
    ];
    return (
      <ConfirmSheet
        title={t("depositDelete.title")}
        body={t("depositDelete.body", { amount: format(deposit.amount), date: formatDate(toDate(deposit.date)) })}
        hint={[twin && t("depositDelete.alsoThere"), short && t("depositDelete.short")].filter(Boolean).join(" ") || undefined}
        confirmLabel={t("common.delete")}
        lockedReason={deleteGuard.reason}
        onConfirm={() =>
          answerOrLetGo(() => remove.mutateAsync(deposit), {
            records: [["investmentContributions", deposit.id]],
            close: onClose,
            succeeded: () => toastDeleted(t("depositDelete.done", { amount: format(deposit.amount) })),
            failed: () => toast.error(t("depositDelete.failed")),
          })
        }
        onClose={() => setAsking(false)}
      >
        <CheckLines title={t("goalWizard.willHappen")} lines={lines} />
      </ConfirmSheet>
    );
  }

  // ── What it was ──
  const main = mainAccount(accounts);
  const card = storedCardName(deposit.accountId, accounts, t) ?? main?.name;
  const place = deposit.coveredBy
    ? { label: t("depositDelete.paidBy"), value: deposit.coveredBy }
    : deposit.heldBy
      ? { label: t("transactions.view.givenFrom"), value: card ? `${card} → ${deposit.heldBy}` : deposit.heldBy }
      : card && { label: t(savings ? "goalWizard.rowHeldIn" : "transactions.view.outOf"), value: card };

  return (
    <Modal isOpen toggle={onClose} centered size="sm">
      <ModalHeader toggle={onClose}>{t("depositDelete.deposit")}</ModalHeader>
      <ModalBody className="d-flex flex-column gap-3">
        <RecordTop icon={goal.icon ?? "💰"} tint={goal.color} name={goal.name} figure={`+${format(deposit.amount)}`} tone={savings ? "goal" : "invest"} />
        <CheckLines lines={[{ label: t("common.date"), value: formatDate(toDate(deposit.date)) }, ...(place ? [place] : []), ...(deposit.notes ? [{ label: t("common.notes"), value: deposit.notes }] : [])]} />
        {why && !isLoading && (
          <p className="small text-body-secondary mb-0" role="note">
            <FiLock size={13} aria-hidden /> {why}
          </p>
        )}
      </ModalBody>
      <DialogFooter remove={<DeleteButton opensConfirm disabled={isLoading || !!stays} title={why} onClick={() => setAsking(true)} />} />
    </Modal>
  );
}
