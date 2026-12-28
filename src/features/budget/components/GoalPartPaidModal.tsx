import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { Modal, ModalBody, ModalHeader } from "reactstrap";
import { toast } from "react-toastify";
import { useTranslation } from "react-i18next";
import { ActionButton } from "../../../shared/buttons";
import { ChoiceTiles, type ChoiceTile } from "../../../shared/components/ChoiceTiles";
import { DialogFooter } from "../../../shared/components/DialogFooter";
import { moneyToneHead } from "../../../shared/components/formModal";
import { RequiredMark } from "../../../shared/components/RequiredMark";
import { onSaved } from "../../../shared/feedback/saveFeedback";
import { useCurrencyConverter } from "../../../shared/hooks/useCurrencyConverter";
import { usePendingRecords } from "../../../shared/hooks/usePendingRecords";
import type { InvestmentGoalWithStats } from "../../../shared/types/IndexTypes";
import { firestoreToDate, formatDay } from "../../../shared/utils/dates";
import { isSpending } from "../../../shared/utils/moneyModel";
import { saveWithoutWaiting } from "../../../shared/utils/saveWithoutWaiting";
import { storedCardName } from "../../accounts/accountsUtils";
import { useAccountList } from "../../accounts/useMoneyAccounts";
import { DeleteTransactionModal } from "../../transactions/components/DeleteTransactionModal";
import { useRecordLocks } from "../../transactions/hooks/useRecordLocks";
import { useTransactionChanges } from "../../transactions/hooks/useTransactionChanges";
import { useCategories, useTransactions } from "../../transactions/hooks/useTransactions";
import { movedToPart } from "../goalExpenseEdit";
import { withPartDone, type PartPaid } from "../goalParts";
import { useGoalMoney } from "../useInvestments";
import { GoalOfDialog } from "./GoalOfDialog";
import { usePartTick } from "./usePartTick";
import styles from "./css/GoalEnd.module.css";

const EditTransactionModal = lazy(() => import("../../transactions/components/EditTransactionModal"));

type Change = "wrong" | "more" | "other" | "delete";
/** «Σε κανένα κομμάτι», in place of a part. */
const NO_PART = "";

/** What was paid of a goal's part, and what of it to change: its ✓ pressed again never takes it off without asking. */
export function GoalPartPaidModal({ goal, row, onClose }: { goal: InvestmentGoalWithStats; row: PartPaid; onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage ?? "en";
  const { format } = useCurrencyConverter();
  const { data: transactions = [] } = useTransactions({ fetch: false });
  const { data: categories = [] } = useCategories();
  const accounts = useAccountList();
  const goalMoney = useGoalMoney();
  const tick = usePartTick(goal);
  const lockOf = useRecordLocks(true);
  const pending = usePendingRecords();
  const { update, remove } = useTransactionChanges();
  const { part, done } = row;

  const paid = transactions.filter((tx) => tx.goalPartId === part.id && isSpending(tx)).sort((a, b) => firestoreToDate(b.date).getTime() - firestoreToDate(a.date).getTime());
  const [picked, setPicked] = useState<string>();
  const expense = paid.length === 1 ? paid[0] : paid.find((tx) => tx.id === picked);
  const [change, setChange] = useState<Exclude<Change, "more">>();
  const [tried, setTried] = useState(false);

  const saved = useRef(false);
  useEffect(() => onSaved("transactions", () => void (saved.current = true)), []);

  const choose = (to: Change) => {
    if (to === "more") {
      tick(part, false);
      return onClose();
    }
    if (!expense) return setTried(true);
    setChange(to);
  };
  const move = (to: string) => {
    if (!expense) return;
    void saveWithoutWaiting(goalMoney, { goalId: goal.id, records: movedToPart(expense.id, to || null, paid.length === 1 ? withPartDone(goal.parts ?? [], part.id, false) : undefined) }, () => toast.error(t("goalEnd.expenseFailed")), [["investmentGoals", goal.id]]);
    toast.success(t(to ? "goals.partPay.moved" : "goals.partPay.movedOut", { name: goal.parts?.find((p) => p.id === to)?.label }));
    onClose();
  };
  const back = () => setChange(undefined);

  if (expense && change === "wrong") {
    return (
      <Suspense fallback={null}>
        <EditTransactionModal transaction={expense} isOpen onClose={() => (saved.current ? onClose() : back())} categories={categories} onSubmit={update} lock={lockOf(expense)} />
      </Suspense>
    );
  }
  if (expense && change === "delete") {
    return <DeleteTransactionModal transaction={expense} isDeleting={pending.busy("transactions", expense.id)} onConfirm={() => remove(expense, onClose)} onClose={back} lock={lockOf(expense)} />;
  }

  const answers: ChoiceTile<Change>[] = [
    { key: "wrong", icon: "✏️", title: t("goals.partPay.wrong"), hint: t("goals.partPay.wrongHint") },
    ...(done ? [{ key: "more" as const, icon: "⏳", title: t("goals.partPay.more"), hint: t("goals.partPay.moreHint") }] : []),
    { key: "other", icon: "↪️", title: t("goals.partPay.notThis", { name: part.label }), hint: t("goals.partPay.notThisHint") },
    { key: "delete", icon: "🗑️", title: t("goals.partPay.remove"), hint: t("goals.partPay.removeHint") },
  ];
  const ask = t(change === "other" ? "goals.partPay.askWhere" : "goals.partPay.askChange");

  return (
    <Modal isOpen toggle={onClose} centered scrollable>
      <ModalHeader className={moneyToneHead("goal")} toggle={onClose}>
        {part.label}
      </ModalHeader>
      <ModalBody>
        <GoalOfDialog goal={goal}>{t(done ? "goals.partPay.paidWhole" : "goals.partPay.already", { amount: format(row.paid) })}</GoalOfDialog>
        {change !== "other" && (
          <>
            {paid.length > 1 && (
              <p className={styles.ask}>
                {t("goals.partPay.which")}
                <RequiredMark />
              </p>
            )}
            <ChoiceTiles
              label={t("goals.partPay.which")}
              required={paid.length > 1}
              value={expense?.id ?? null}
              onPick={setPicked}
              choices={paid.map((tx) => ({ key: tx.id, title: tx.description || "—", hint: [formatDay(tx.date, lang), storedCardName(tx.accountId, accounts, t)].filter(Boolean).join(" · "), side: format(Math.abs(tx.amount)) }))}
            />
            {tried && !expense && <div className="invalid-feedback d-block">{t("goals.partPay.pickWhich")}</div>}
          </>
        )}
        <p className={`${styles.ask} mt-3`}>{ask}</p>
        {change === "other" ? (
          <ChoiceTiles
            label={ask}
            onOpen={move}
            choices={[...(goal.parts ?? []).filter((p) => p.id !== part.id).map((p) => ({ key: p.id, title: p.label })), { key: NO_PART, title: t("goals.partPay.noPart"), hint: t("goals.partPay.noPartHint") }]}
          />
        ) : (
          <ChoiceTiles label={ask} onOpen={choose} choices={answers} />
        )}
      </ModalBody>
      <DialogFooter
        back={
          change === "other" ? (
            <ActionButton intent="back" onClick={back}>
              ‹ {t("common.back")}
            </ActionButton>
          ) : (
            <ActionButton intent="cancel" onClick={onClose}>
              {t("common.close")}
            </ActionButton>
          )
        }
      />
    </Modal>
  );
}
