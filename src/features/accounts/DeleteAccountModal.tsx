import { useMemo, useRef, useState } from "react";
import { Modal, ModalBody, ModalHeader } from "reactstrap";
import { useTranslation } from "react-i18next";
import { ActionButton } from "../../shared/buttons";
import { ChoiceTiles } from "../../shared/components/ChoiceTiles";
import { DialogFooter } from "../../shared/components/DialogFooter";
import { FORM_MODAL } from "../../shared/components/formModal";
import { RequiredMark } from "../../shared/components/RequiredMark";
import { SkeletonRows } from "../../shared/components/Skeletons";
import { useCurrencyConverter } from "../../shared/hooks/useCurrencyConverter";
import { useOfflineGuard } from "../../shared/hooks/useOfflineGuard";
import { useRunOnce } from "../../shared/hooks/useRunOnce";
import { round2 } from "../../shared/utils/rounding";
import type { InvestmentGoalWithStats } from "../../shared/types/IndexTypes";
import { GONE, cardsAfter, goalsKeptIn, keepsGoalMoney, type GoalPlaces } from "../budget/goalPlacing";
import { useInvestmentGoals } from "../budget/useInvestments";
import type { MoneyAccount } from "./accountsUtils";
import { useMoneyAccounts } from "./useMoneyAccounts";
import styles from "./css/DeleteAccountModal.module.css";

/** Where the money of each goal the account kept is now. */
export interface GoalAnswers {
  goals: InvestmentGoalWithStats[];
  places: GoalPlaces;
}

/**
 * Deleting a bank or cash. When it keeps money of goals, each goal is asked
 * where that money is now — another card, or no longer there — and what it does
 * to the cards is said before anything is deleted. Nothing is chosen for the
 * user. The last account there is has nowhere else to name: the goals keep
 * their money, and the dialog says so.
 */
export default function DeleteAccountModal({ account, onConfirm, onClose }: { account: MoneyAccount; onConfirm: (answers?: GoalAnswers) => void | Promise<unknown>; onClose: () => void }) {
  const { t } = useTranslation();
  const { format } = useCurrencyConverter();
  const deleteGuard = useOfflineGuard("delete");
  const { accounts, checkIns, transactions } = useMoneyAccounts();
  const { data: goals, missing } = useInvestmentGoals();
  const [places, setPlaces] = useState<GoalPlaces>({});
  const [tried, setTried] = useState(false);
  const [run, working] = useRunOnce();
  const asked = useRef(new Map<string, HTMLDivElement>());

  const waiting = missing && keepsGoalMoney(transactions, accounts, account.id);
  const kept = useMemo(() => goalsKeptIn(goals, transactions, accounts, account.id), [goals, transactions, accounts, account.id]);
  const others = accounts.filter((a) => a.id !== account.id);
  const asks = kept.length > 0 && others.length > 0;
  const after = useMemo(
    () => cardsAfter({ goals: kept.map((k) => k.goal), places, accounts, accountId: account.id, checkIns, transactions }),
    [kept, places, accounts, account.id, checkIns, transactions],
  );
  const total = (rows: typeof kept) => round2(rows.reduce((sum, k) => sum + k.amount, 0));
  const gone = total(kept.filter((k) => places[k.goal.id] === GONE));

  const close = () => {
    if (!working) onClose();
  };
  const submit = () => {
    if (!asks) return void run(() => onConfirm());
    setTried(true);
    const missed = kept.find((k) => !places[k.goal.id]);
    if (missed) return asked.current.get(missed.goal.id)?.scrollIntoView?.({ block: "center", behavior: "smooth" });
    void run(() => onConfirm({ goals: kept.map((k) => k.goal), places }));
  };

  return (
    <Modal {...(asks || working ? FORM_MODAL : {})} isOpen toggle={close} keyboard={!working} centered scrollable size={asks ? undefined : "sm"}>
      <ModalHeader toggle={working ? undefined : close}>{t("accounts.delete")}</ModalHeader>
      <ModalBody>
        <p className="mb-0" style={{ fontSize: "var(--fs-lead)", overflowWrap: "anywhere" }}>
          {t("accounts.deleteConfirm", { name: account.name })}
        </p>
        {waiting && <SkeletonRows count={2} icon={false} />}

        {asks && (
          <>
            <p className="fw-semibold mt-3 mb-0" style={{ fontSize: "var(--fs-lead)" }}>
              {t("accounts.goalMoney.ask", { count: kept.length })}
              <RequiredMark />
            </p>
            {kept.map(({ goal, amount }) => (
              <div
                key={goal.id}
                className="mt-3"
                ref={(el) => {
                  if (el) asked.current.set(goal.id, el);
                  else asked.current.delete(goal.id);
                }}
              >
                <div className={styles.goal}>
                  <span>
                    <span aria-hidden>{goal.icon ?? "🎯"}</span> {goal.name}
                  </span>
                  <span className={styles.amount}>{format(amount)}</span>
                </div>
                <ChoiceTiles
                  compact
                  required
                  label={goal.name}
                  value={places[goal.id]}
                  onPick={(place) => !working && setPlaces((all) => ({ ...all, [goal.id]: place }))}
                  choices={[...others.map((a) => ({ key: a.id, title: a.name })), { key: GONE, title: t("accounts.goalMoney.gone") }]}
                />
                {tried && !places[goal.id] && (
                  <div className="invalid-feedback d-block" role="alert">
                    {t("accounts.goalMoney.pick", { name: goal.name })}
                  </div>
                )}
              </div>
            ))}
            {(after.length > 0 || gone > 0) && (
              <div className={`alert alert-info small py-2 mt-3 mb-0 ${styles.effect}`} role="status">
                {after.map(({ account: card, held, money }) => (
                  <div key={card.id}>
                    {!money
                      ? t("accounts.goalMoney.setAside", { card: card.name, held: format(held) })
                      : money.free < 0
                        ? t("accounts.goalMoney.short", { card: card.name, has: format(money.expected), held: format(money.held) })
                        : t("accounts.goalMoney.free", { card: card.name, has: format(money.expected), held: format(money.held), free: format(money.free) })}
                  </div>
                ))}
                {gone > 0 && <div>{t("accounts.goalMoney.leaves", { amount: format(gone) })}</div>}
              </div>
            )}
          </>
        )}
        {kept.length > 0 && others.length === 0 && <p className="small text-body-secondary mt-3 mb-0">{t("accounts.goalMoney.lastCard", { amount: format(total(kept)) })}</p>}
        {deleteGuard.locked && <p className="small text-body-secondary mt-2 mb-0">{deleteGuard.reason}</p>}
      </ModalBody>
      <DialogFooter
        back={
          <ActionButton intent="cancel" onClick={close} disabled={working}>
            {t("common.cancel")}
          </ActionButton>
        }
      >
        <ActionButton intent="destroy" onClick={submit} aria-busy={working || undefined} disabled={working || waiting || deleteGuard.locked}>
          {working ? t("common.deleting") : t("common.delete")}
        </ActionButton>
      </DialogFooter>
    </Modal>
  );
}
