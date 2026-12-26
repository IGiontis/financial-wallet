import { useMemo, useState } from "react";
import { Modal, ModalBody, ModalFooter, ModalHeader } from "reactstrap";
import { ActionButton } from "../../../shared/buttons";
import { Trans, useTranslation } from "react-i18next";
import type { InvestmentGoalWithStats } from "../../../shared/types/IndexTypes";
import { useOfflineGuard } from "../../../shared/hooks/useOfflineGuard";
import { useCurrencyConverter } from "../../../shared/hooks/useCurrencyConverter";
import { dateFormat } from "../../../shared/utils/dates";
import { useMoneyAccounts } from "../../accounts/useMoneyAccounts";
import { deletionLines } from "./deletionLines";
import { goalDeletion, goalHolding, ownSaved } from "../goalHolding";
import { CheckLines, FormCheck } from "../../../shared/components/FormCheck";
import { SkeletonRows } from "../../../shared/components/Skeletons";
import { goalLoans, type GoalLoan, type LoanAnswer } from "../goalLoans";
import { useGoalLoans } from "../useGoalLoans";
import type { CoveredErase } from "../../../firebase/firestore";
import { RequiredMark } from "../../../shared/components/RequiredMark";
import { withRefund, type GoalRefund } from "../goalRefund";
import { GoalRefundFields } from "./GoalRefundFields";
import { useGoalRefund } from "./useGoalRefund";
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
  /** What it had paid and was given back: written with the delete (`refundRecords`), and how much — for the toast. */
  refund?: GoalRefund;
  refunded?: number;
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
 *
 * What a goal still open had already paid is asked about too: given back, all or
 * some, or lost (`GoalRefundFields`). Nothing is chosen for you.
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
  const holding = useMemo(() => goalHolding(goal, transactions), [goal, transactions]);
  /** What it had already paid, if it did not happen after all: given back, or lost. */
  const refund = useGoalRefund(goal);
  const inBanks = holding.inBanks > 0.005;
  // What someone else paid of it: every loan the goal links to, complete — the
  // debts list waited for, and any linked debt it lacks read from the server.
  const { debts, loading: loansLoading } = useGoalLoans(goal);
  const moneyLoading = accountsLoading || loansLoading || refund.isLoading;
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
  const held = goal.totalSaved > 0 || asked.length > 0 || refund.asked;
  // A goal paid all by someone else has no money of yours to free.
  const ownHeld = ownSaved(goal) > 0.005;

  // Once the loans are known: only they are asked about.
  const [stageSet, setStage] = useState<"choose" | "review" | null>(null);
  const asks = asked.length > 0 || refund.asked;
  const stage = stageSet ?? (asks ? "choose" : "review");
  const { cards, spendable } = goalDeletion(goal.id, accounts, latest, transactions, stage === "review" ? withRefund(transactions, refund.records({ goalGoes: true })) : transactions);
  const [tried, setTried] = useState(false);
  const dayFmt = useMemo(() => dateFormat("dayShort", i18n.language === "el" ? "el-GR" : "en-GB"), [i18n.language]);
  // A person with two loans on the goal: each question names its day, so the two can be told apart.
  const twice = (l: GoalLoan) => loans.filter((o) => o.person === l.person).length > 1;
  const askOf = (l: GoalLoan) => t(twice(l) ? "goalDelete.askCoveredOn" : "goalDelete.askCovered", { who: l.person, amount: format(l.amount), date: dayFmt.format(l.date) });

  const next = () => {
    setTried(true);
    refund.setTried(true);
    if (loansChosen && refund.ready) setStage("review");
  };

  const name = (
    <strong>
      {goal.icon} {goal.name}
    </strong>
  );

  const cardLines = deletionLines(cards, accounts, format, t);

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
            {refund.asked && (
              <div className="mb-3">
                <GoalRefundFields refund={refund} />
              </div>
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
            <p style={{ fontSize: "var(--fs-text)", color: "var(--color-text-secondary)", marginTop: 8, marginBottom: 0 }}>{t(goal.ended?.to ? "goalDelete.movedWarning" : goal.ended?.how === "spent" ? "goalDelete.endedWarning" : "investments.deleteWarning", { name: goal.ended?.to?.name })}</p>
            {/* Money someone held paid an expense on another card: without the goal's records the two cards part again. */}
            {cards.some((c) => c.before !== c.after) && (
              <div className="mt-3">
                <CheckLines title={t("goalDelete.cardsChange")} lines={cardLines} />
              </div>
            )}
          </>
        )}

        {!moneyLoading && stage === "review" && held && (
          <FormCheck icon={goal.icon ?? "💰"} tint={goal.color} title={goal.name} figure={format(goal.totalSaved)} line={t("goalDelete.inIt")}>
            <CheckLines
              title={t("goalWizard.willHappen")}
              lines={[
                { label: t("goalDelete.theGoal"), value: t("goalDelete.goesAway") },
                // Every loan, what becomes of it and of its expense — with the amounts.
                ...loans
                  .filter((l) => l.state !== "closed")
                  .flatMap((l) => {
                    const erase = answers[l.debtId] === "erase";
                    return [
                      {
                        label: t("goalDelete.theDebtOf", { who: l.person, amount: format(l.state === "repaid" ? l.remaining : l.amount) }),
                        value: t(erase ? "goalDelete.erased" : l.state === "repaid" ? "goalDelete.debtStaysLeft" : "goalDelete.debtStays"),
                      },
                      ...(l.expenseId ? [{ label: t("goalDelete.theExpense", { amount: format(l.amount) }), value: t(erase ? "goalDelete.erased" : "goalDelete.expenseStays") }] : []),
                    ];
                  }),
                ...(refund.back > 0.005 ? [{ label: t("goalRefund.back"), value: format(refund.back) }] : []),
                ...(refund.asked ? [{ label: t("goalRefund.left"), value: format(refund.lost) }] : []),
                ...holding.holders.map((h) => ({ label: t("goalDelete.givesBack", { who: h.name }), value: format(h.amount) })),
                ...cardLines,
                ...(inBanks ? [{ label: t("goalDelete.theMoney", { amount: format(holding.inBanks) }), value: t("goalDelete.backToSpendable") }] : []),
                ...(ownHeld && spendable ? [{ label: t("goalDelete.spendable"), value: `${format(spendable.before)} → ${format(spendable.after)}` }] : []),
              ]}
            />
            {ownHeld && !goal.ended && <p className="small text-body-secondary">{t("goalDelete.spentInstead")}</p>}
          </FormCheck>
        )}

        {deleteGuard.locked && <p style={{ fontSize: "var(--fs-small)", color: "var(--color-text-secondary)", marginTop: 8, marginBottom: 0 }}>{deleteGuard.reason}</p>}
      </ModalBody>
      <ModalFooter className="justify-content-between">
        {stage === "review" && asks ? (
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
            disabled={working || deleteGuard.locked || !loansChosen || !refund.ready || moneyLoading}
            onClick={() =>
              void run(() =>
                onConfirm({
                  ...(erased.length > 0 ? { erase: erased.map((l) => ({ debtId: l.debtId, ...(l.expenseId ? { expenseId: l.expenseId } : {}) })), erasedNames: names(erased) } : {}),
                  ...(kept.length > 0 ? { keptNames: names(kept) } : {}),
                  ...(refund.back > 0.005 ? { refund: refund.records({ goalGoes: true }), refunded: refund.back } : {}),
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
