import { Fragment, useMemo, useState } from "react";
import { Modal, ModalBody, ModalFooter, ModalHeader } from "reactstrap";
import { ActionButton } from "../../../shared/buttons";
import { Trans, useTranslation } from "react-i18next";
import type { InvestmentGoalWithStats } from "../../../shared/types/IndexTypes";
import { useOfflineGuard } from "../../../shared/hooks/useOfflineGuard";
import { useCurrencyConverter } from "../../../shared/hooks/useCurrencyConverter";
import { dateFormat } from "../../../shared/utils/dates";
import { round2 } from "../../../shared/utils/rounding";
import { useMoneyAccounts } from "../../accounts/useMoneyAccounts";
import { expectedByAccount, goalHeldTotal, mainAccount } from "../../accounts/accountsUtils";
import { goalHolding, ownSaved, undoByAccount } from "../goalHolding";
import wizard from "../../transactions/components/css/TransactionWizard.module.css";
import { SkeletonRows } from "../../../shared/components/Skeletons";
import { goalLoans, type GoalLoan, type LoanAnswer } from "../goalLoans";
import { useGoalLoans } from "../useGoalLoans";
import type { CoveredErase } from "../../../firebase/firestore";
import { RequiredMark } from "../../../shared/components/RequiredMark";
import { useRunOnce } from "../../../shared/hooks/useRunOnce";

/** What becomes of the loans of a goal that is deleted. */
export interface GoalEnding {
  /**
   * Loans someone took on for the goal that are owed no more — cancelled and
   * refunded to them, or typed by mistake: taken back with the goal, as if they
   * never happened (`CoveredErase`). Loans not named here stay in «Χρέη».
   */
  erase?: CoveredErase[];
  /** Who those loans were with, and who is still owed — for the toast. */
  erasedNames?: string[];
  keptNames?: string[];
}

/** Each person once, in the order asked. */
const names = (loans: GoalLoan[]) => [...new Set(loans.map((l) => l.person))];

/**
 * Deleting a savings goal: what goes with it is shown card by card, and only
 * then is it deleted. Every record of it is taken back — whoever was holding
 * some of its money gives it back to the card it came from, what sat in your
 * bank is free again. Money that was spent is said on the goal itself
 * (`GoalEndModal`), not here.
 *
 * And for each loan someone took on to pay part of it (`goalLoans`, found by
 * their stored links): still owed — the debt and its expense stay — or owed no
 * more — the debt, its expense, its deposit and its cash records go with the
 * goal. A loan already partly paid back is not asked: it stays, and says so.
 * Nothing is chosen for you.
 */
export function GoalDeleteModal({ goal, isDeleting, onConfirm, onClose }: { goal: InvestmentGoalWithStats; isDeleting: boolean; onConfirm: (ending: GoalEnding) => void | Promise<unknown>; onClose: () => void }) {
  const { t, i18n } = useTranslation();
  // Runs once: from the press until the delete answers, nothing here can be
  // pressed again or close the dialog (`.claude/rules/ui.md`).
  const [run, running] = useRunOnce();
  const working = running || isDeleting;
  const close = () => {
    if (!working) onClose();
  };
  const deleteGuard = useOfflineGuard("delete");
  const { format } = useCurrencyConverter();
  // Fetched — see `ContributionWizard`: without the goal's records, money
  // handed to someone reads as money in the bank.
  const { accounts, latest, transactions, isLoading: accountsLoading } = useMoneyAccounts();
  const holds = useMemo(() => expectedByAccount(accounts, latest, transactions), [accounts, latest, transactions]);
  const holding = useMemo(() => goalHolding(goal, transactions), [goal, transactions]);
  const undo = useMemo(() => undoByAccount(goal.id, transactions), [goal.id, transactions]);
  const inBanks = holding.inBanks > 0.005;
  // What someone else paid of it: every loan the goal links to, complete — the
  // debts list waited for, and any linked debt it lacks read from the server.
  const { debts, loading: loansLoading } = useGoalLoans(goal);
  const moneyLoading = accountsLoading || loansLoading;
  const loans = useMemo(() => goalLoans(goal, debts, transactions), [goal, debts, transactions]);
  // Per loan, not per person: the same person's two loans may end differently
  // (one still owed, one typed twice by mistake). Nothing is chosen for you.
  const [answers, setAnswers] = useState<Record<string, LoanAnswer>>({});
  const { asked, loansChosen, erased, kept } = useMemo(() => {
    const open = loans.filter((l) => l.state === "open");
    return {
      asked: open,
      loansChosen: open.every((l) => answers[l.debtId] !== undefined),
      erased: open.filter((l) => answers[l.debtId] === "erase"),
      kept: loans.filter((l) => l.state !== "closed" && answers[l.debtId] !== "erase"),
    };
  }, [loans, answers]);
  const held = goal.totalSaved > 0 || asked.length > 0;
  // A goal paid all by someone else has no money of yours to free.
  const ownHeld = ownSaved(goal) > 0.005;

  // Once the loans are known: only they are asked about.
  const [stageSet, setStage] = useState<"choose" | "review" | null>(null);
  const stage = stageSet ?? (asked.length > 0 ? "choose" : "review");
  const [tried, setTried] = useState(false);
  const dayFmt = useMemo(() => dateFormat("dayShort", i18n.language === "el" ? "el-GR" : "en-GB"), [i18n.language]);
  // A person with two loans on the goal: each question names its day, so the two can be told apart.
  const twice = (l: GoalLoan) => loans.filter((o) => o.person === l.person).length > 1;
  const askOf = (l: GoalLoan) => t(twice(l) ? "goalDelete.askCoveredOn" : "goalDelete.askCovered", { who: l.person, amount: format(l.amount), date: dayFmt.format(l.date) });

  // ── Card by card ──
  const main = mainAccount(accounts);
  const nameOf = (id: string | undefined) => {
    const named = accounts.find((a) => a.id === id);
    return named ? named.name : main ? t("bills.pay.mainCard", { name: main.name }) : t("accounts.noCard");
  };
  const idOf = (id: string | undefined) => (accounts.some((a) => a.id === id) ? (id as string) : (main?.id ?? ""));
  const total = round2(Object.values(holds).reduce((sum, n) => sum + n, 0));
  const spendable = round2(total - goalHeldTotal(transactions));

  // What it frees: what someone else paid was spent the day they paid.
  const own = ownSaved(goal);

  const next = () => {
    setTried(true);
    if (loansChosen) setStage("review");
  };

  const name = (
    <strong>
      {goal.icon} {goal.name}
    </strong>
  );

  const cardRow = (id: string, delta: number, note?: string) => {
    const now = holds[idOf(id)];
    return (
      <div key={`${id}:${note ?? ""}`}>
        <span>
          {nameOf(id)}
          {note && <span className="d-block small text-body-secondary">{note}</span>}
        </span>
        <strong>{now === undefined || Math.abs(delta) < 0.005 ? t("goalWizard.cardUnchanged") : `${format(now)} → ${format(round2(now + delta))}`}</strong>
      </div>
    );
  };

  return (
    <Modal isOpen toggle={close} centered scrollable size={held ? undefined : "sm"} backdrop={working ? "static" : true} keyboard={!working}>
      <ModalHeader toggle={working ? undefined : close}>{t("common.delete")}</ModalHeader>
      <ModalBody>
        {moneyLoading && <SkeletonRows count={3} icon={false} />}
        {!moneyLoading && stage === "choose" && (
          <>
            <p style={{ fontSize: "var(--fs-lead)", marginBottom: 8 }}>
              {/* The name goes in as an element, so whatever the user typed is never read as markup. */}
              <Trans i18nKey="investments.deleteConfirm" components={{ name }} />
            </p>
            {holding.holders.length > 0 && (
              <p className="small text-body-secondary mb-2">
                {holding.holders.map((h) => t("goalDelete.heldByNote", { who: h.name, amount: format(h.amount) })).join(" · ")}
                {inBanks && ` · ${t("goalDelete.inBanksNote", { amount: format(holding.inBanks) })}`}
              </p>
            )}
            {/* What someone else paid: still owed, or owed no more — cancelled and refunded, or typed by mistake. */}
            {asked.map((l) => (
              <div key={l.debtId} className="mb-3">
                <p className="fw-semibold mb-2" style={{ fontSize: "var(--fs-lead)" }}>
                  {askOf(l)}
                  <RequiredMark />
                </p>
                <div className="d-flex flex-column gap-2" role="radiogroup" aria-label={askOf(l)} aria-required>
                  {(["kept", "erase"] as const).map((value) => (
                    <button
                      key={value}
                      type="button"
                      role="radio"
                      aria-checked={answers[l.debtId] === value}
                      className={`btn text-start ${answers[l.debtId] === value ? "btn-primary" : "btn-outline-secondary"}`}
                      onClick={() => setAnswers({ ...answers, [l.debtId]: value })}
                    >
                      <div className="fw-semibold">{t(value === "erase" ? "goalDelete.coveredErase" : "goalDelete.coveredKept")}</div>
                      <div className="small" style={{ opacity: 0.8 }}>
                        {t(value === "erase" ? "goalDelete.coveredEraseHint" : "goalDelete.coveredKeptHint", { who: l.person, amount: format(l.amount) })}
                      </div>
                    </button>
                  ))}
                </div>
                {tried && answers[l.debtId] === undefined && <div className="small text-danger mt-2">{t("goalDelete.pickOne")}</div>}
              </div>
            ))}
            {/* Paid back in part already: it stays, whatever becomes of the goal — erasing it would erase repayments that moved a card. */}
            {loans
              .filter((l) => l.state === "repaid")
              .map((l) => (
                <p key={l.debtId} className="small text-body-secondary mb-2">
                  {t("goalDelete.coveredRepaidNote", { who: l.person, amount: format(l.amount), repaid: format(l.repaid), left: format(l.remaining) })}
                </p>
              ))}
            {/* Settled or let go of already: history, nothing to ask. */}
            {loans
              .filter((l) => l.state === "closed")
              .map((l) => (
                <p key={l.debtId} className="small text-body-secondary mb-2">
                  {t("goalDelete.coveredNote", { who: l.person, amount: format(l.amount) })}
                </p>
              ))}
          </>
        )}

        {!moneyLoading && stage === "review" && !held && (
          <>
            <p style={{ fontSize: "var(--fs-lead)", margin: 0 }}>
              <Trans i18nKey="investments.deleteConfirm" components={{ name }} />
            </p>
            <p style={{ fontSize: "var(--fs-text)", color: "var(--color-text-secondary)", marginTop: 8, marginBottom: 0 }}>{t(goal.ended?.how === "spent" ? "goalDelete.endedWarning" : "investments.deleteWarning")}</p>
            {/* Money someone held paid an expense on another card: without the goal's records the two cards part again. */}
            {Object.keys(undo).length > 0 && (
              <div className={`${wizard.reviewRows} mt-3`} role="group" aria-label={t("goalDelete.cardsChange")}>
                <div>
                  <span>{t("goalDelete.cardsChange")}</span>
                </div>
                {Object.entries(undo).map(([id, delta]) => cardRow(id, delta))}
              </div>
            )}
          </>
        )}

        {!moneyLoading && stage === "review" && held && (
          <>
            <p className={wizard.prompt}>{t("goalDelete.reviewTitle")}</p>
            <div className={wizard.reviewRows}>
              <div>
                <span>{t("goalDelete.rowGoal")}</span>
                <strong>
                  {goal.icon} {goal.name} · {format(goal.totalSaved)}
                </strong>
              </div>
            </div>

            <div className={`${wizard.reviewRows} mt-3`} role="group" aria-label={t("goalWizard.willHappen")}>
              <div>
                <span>{t("goalWizard.willHappen")}</span>
              </div>
              <div>
                <span>{t("goalDelete.theGoal")}</span>
                <strong>{t("goalDelete.goesAway")}</strong>
              </div>
              {/* Every loan, what becomes of it and of its expense — with the amounts. */}
              {loans
                .filter((l) => l.state !== "closed")
                .map((l) => {
                  const erase = answers[l.debtId] === "erase";
                  return (
                    <Fragment key={l.debtId}>
                      <div>
                        <span>{t("goalDelete.theDebtOf", { who: l.person, amount: format(l.state === "repaid" ? l.remaining : l.amount) })}</span>
                        <strong>{t(erase ? "goalDelete.erased" : l.state === "repaid" ? "goalDelete.debtStaysLeft" : "goalDelete.debtStays")}</strong>
                      </div>
                      {l.expenseId && (
                        <div>
                          <span>{t("goalDelete.theExpense", { amount: format(l.amount) })}</span>
                          <strong>{t(erase ? "goalDelete.erased" : "goalDelete.expenseStays")}</strong>
                        </div>
                      )}
                    </Fragment>
                  );
                })}
              {holding.holders.map((h) => (
                <div key={h.name}>
                  <span>{t("goalDelete.givesBack", { who: h.name })}</span>
                  <strong>{format(h.amount)}</strong>
                </div>
              ))}
              {Object.entries(undo).map(([id, delta]) => cardRow(id, delta))}
              {inBanks && (
                <div>
                  <span>{t("goalDelete.theMoney", { amount: format(holding.inBanks) })}</span>
                  <strong>{t("goalDelete.backToSpendable")}</strong>
                </div>
              )}
              {ownHeld && (
                <div>
                  <span>{t("goalDelete.spendable")}</span>
                  <strong>
                    {format(spendable)} → {format(round2(spendable + own))}
                  </strong>
                </div>
              )}
            </div>
            {ownHeld && !goal.ended && <p className="small text-body-secondary mt-3 mb-0">{t("goalDelete.spentInstead")}</p>}
          </>
        )}

        {deleteGuard.locked && <p style={{ fontSize: "var(--fs-small)", color: "var(--color-text-secondary)", marginTop: 8, marginBottom: 0 }}>{deleteGuard.reason}</p>}
      </ModalBody>
      <ModalFooter className="justify-content-between">
        {stage === "review" && asked.length > 0 ? (
          <ActionButton intent="back" onClick={() => setStage("choose")} disabled={working}>
            ‹ {t("common.back")}
          </ActionButton>
        ) : (
          <ActionButton intent="cancel" onClick={close} disabled={working}>
            {t("common.cancel")}
          </ActionButton>
        )}
        {stage === "choose" ? (
          <ActionButton intent="next" onClick={next} disabled={moneyLoading}>
            {t("common.next")} ›
          </ActionButton>
        ) : (
          <ActionButton
            intent="destroy"
            aria-busy={working || undefined}
            disabled={working || deleteGuard.locked || !loansChosen || moneyLoading}
            onClick={() =>
              void run(() =>
                onConfirm({
                  ...(erased.length > 0 ? { erase: erased.map((l) => ({ debtId: l.debtId, ...(l.expenseId ? { expenseId: l.expenseId } : {}) })), erasedNames: names(erased) } : {}),
                  ...(kept.length > 0 ? { keptNames: names(kept) } : {}),
                }),
              )
            }
          >
            {working ? t("common.deleting") : t("common.delete")}
          </ActionButton>
        )}
      </ModalFooter>
    </Modal>
  );
}
