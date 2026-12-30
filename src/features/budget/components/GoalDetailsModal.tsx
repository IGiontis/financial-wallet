import { Fragment, useState } from "react";
import { Modal, ModalBody, ModalHeader } from "reactstrap";
import { ActionButton } from "../../../shared/buttons";
import { ActionList, ActionRow } from "../../../shared/components/ActionList";
import { ActionsButton } from "../../../shared/components/ActionsButton";
import { DialogFooter } from "../../../shared/components/DialogFooter";
import { SteadyScreens } from "../../../shared/components/SteadyScreens";
import { ViewBack } from "../../../shared/components/ViewBack";
import { useWindowViews } from "../../../shared/hooks/useWindowViews";
import { useTranslation } from "react-i18next";
import { FiClock, FiCornerUpLeft, FiCreditCard, FiEdit2, FiHelpCircle, FiMinus, FiPause, FiPlay, FiPlus } from "react-icons/fi";
import type { InvestmentGoalWithStats } from "../../../shared/types/IndexTypes";
import type { GoalCardProps } from "./InvestmentsShared";
import { DeleteButton } from "../../../shared/components/DeleteButton";
import i18n from "../../../i18n";
import { daysSinceContribution, formatDate, getGoalTypeLabel, getStatusConfig, goalHeadline, perWeek, projectedFinish, savingPace, stillThisMonth, toDate, toGo, whenFigure } from "./goalDisplay";
import styles from "./css/GoalDetails.module.css";
import { useGoalWhy } from "./useGoalWhy";
import { canSpendFrom, hasMoneyToEnd, useGoalEnd, useGoalSpending } from "./useGoalEnd";
import { CoveredMark } from "./CoveredMark";
import { GoalPlace } from "./GoalPlace";
import { ownSaved } from "../goalHolding";
import { wholePercent } from "../../../shared/utils/rounding";
import { dateFormat } from "../../../shared/utils/dates";
import { RollingFigure } from "../../../shared/motion/RollingFigure";
import { ProgressRing } from "./ProgressRing";
import { goalNextStep } from "../investmentsUtils";


// The same reading the goal card makes (`GoalCard` in InvestmentsShared), for the sheet a list row opens.

interface GoalSummary {
  /** Solid colour token for rings and borders, and its readable text twin. */
  accent: string;
  accentText: string;
  statusLabel?: string;
  isPaused: boolean;
  isRecurring: boolean;
  /** Reached, and not the kind that starts over: nothing more to put in. */
  isDone: boolean;
  saved: number;
  target: number;
  pct: number;
  hasTarget: boolean;
  /** "Deadline 15 Nov 2026 · 2 months with this one", or the kind of goal. */
  subtitle: string;
  /** The one line worth reading: where the pace lands, or how this period stands. */
  note?: { text: string; tone?: string };
  /** Three figures for the sheet's foot. */
  figures: { label: string; value: string; tone?: string }[];
}

function goalSummary(goal: InvestmentGoalWithStats, formatCurrency: (n: number) => string, now: Date = new Date()): GoalSummary {
  const t = i18n.t.bind(i18n);
  const isTargetedGoal = goal.goalType === "targeted";
  const isRecurring = goal.targetPeriod === "monthly" || goal.targetPeriod === "yearly";
  const isYearly = goal.targetPeriod === "yearly";
  const isPaused = !goal.isActive && !goal.isCompleted;
  const isDone = goal.isCompleted && goal.goalType !== "open_ended" && !isRecurring;

  const arrears = goal.arrears ?? 0;
  const missedMonths = goal.missedMonths ?? 0;
  const periodSurplus = goal.periodSurplus ?? 0;
  const periodCredit = goal.periodCredit ?? 0;
  const targetAmount = goal.targetAmount ?? 0;
  const currentPeriodSaved = goal.currentPeriodSaved ?? 0;
  const remaining = goal.remaining ?? 0;
  const totalDue = Math.max(targetAmount - periodCredit, 0) + arrears;

  // Gated on status, the single source of truth: raw arrears and surplus can
  // both be non-zero at once, and reading them alone shows contradictions.
  const hasDebt = arrears > 0 && goal.status === "behind";
  const isAhead = periodSurplus > 0 && goal.status === "ahead";
  const isCreditCovered = periodCredit > 0 && !hasDebt && goal.status !== "behind" && remaining === 0 && currentPeriodSaved === 0;
  const isWithdrawalDebt = !hasDebt && !isCreditCovered && !isAhead && goal.status === "behind" && remaining > 0;

  const projection = projectedFinish(goal, now);
  const pace = savingPace(goal, now);
  const quietDays = daysSinceContribution(goal, now);
  const monthYear = (date: Date) => dateFormat("monthYearShort", i18n.resolvedLanguage ?? "en").format(date);

  const note = ((): GoalSummary["note"] => {
    if (isRecurring) {
      if (hasDebt) return { text: `${formatCurrency(Math.max(totalDue - currentPeriodSaved, 0))} ${t("goals.stillOwed")}`, tone: "var(--color-expense-text)" };
      if (isCreditCovered) return { text: `${t("goals.coveredByCarryover")} · ${formatCurrency(periodCredit)}`, tone: "var(--color-income-text)" };
      if (isAhead) return { text: `${formatCurrency(periodSurplus)} ${t("goals.surplus").toLowerCase()}`, tone: "var(--color-income-text)" };
      if (isWithdrawalDebt) return { text: `${formatCurrency(remaining)} ${t("goals.stillOwed")}`, tone: "var(--color-expense-text)" };
      return undefined;
    }
    if (isDone) return undefined;
    if (projection) {
      const when = t("goals.finishesIn", { month: monthYear(projection.date) });
      // On its plan, a slow average is no alarm — see the card.
      if (projection.monthsLate && goal.status === "on_track") {
        const still = stillThisMonth(goalNextStep(goal, now), formatCurrency, now);
        return still ? { text: still } : undefined;
      }
      if (projection.monthsLate) return { text: `${when} · ${t("goals.monthsPastDeadline", { count: projection.monthsLate })}`, tone: "var(--color-expense-text)" };
      if (projection.monthsEarly) return { text: `${when} · ${t("goals.monthsToSpare", { count: projection.monthsEarly })}`, tone: "var(--color-income-text)" };
      return { text: when };
    }
    // Nothing in the pot yet: no rate to project from, and guessing one would be inventing a date.
    if (isTargetedGoal && remaining > 0 && !pace) {
      return goal.monthlyRequired ? { text: t("goals.startWith", { amount: formatCurrency(perWeek(goal.monthlyRequired)) }) } : { text: t("goals.noPaceYet") };
    }
    return undefined;
  })();

  const lastMoveValue = quietDays === undefined ? t("goals.neverShort") : t("goals.daysShort", { count: quietDays });
  const figures: GoalSummary["figures"] = isRecurring
    ? hasDebt
      ? [
          { label: t(isYearly ? "goals.yearsBehindCount" : "goals.monthsBehindCount", { count: missedMonths }), value: String(missedMonths), tone: "var(--color-expense-text)" },
          { label: t("goals.stillOwed"), value: formatCurrency(remaining), tone: "var(--color-expense-text)" },
          { label: t(isYearly ? "goals.thisYearShort" : "goals.thisMonthShort"), value: formatCurrency(currentPeriodSaved) },
        ]
      : [
          { label: t(isYearly ? "goals.thisYearShort" : "goals.thisMonthShort"), value: formatCurrency(currentPeriodSaved) },
          { label: t("goals.targetLabel").toLowerCase(), value: formatCurrency(targetAmount) },
          { label: t("goals.allTime"), value: formatCurrency(goal.totalSaved) },
        ]
    : isTargetedGoal
      ? goal.monthlyRequired !== undefined
        ? pace
          ? [
              { label: t("goals.aMonth"), value: formatCurrency(goal.monthlyRequired) },
              { label: t("goals.yourPace"), value: formatCurrency(pace), tone: pace < goal.monthlyRequired ? "var(--color-expense-text)" : "var(--color-income-text)" },
              { label: t("goals.lastMove"), value: lastMoveValue },
            ]
          : [
              { label: t("goals.aMonth"), value: formatCurrency(goal.monthlyRequired) },
              { label: t("goals.aWeek"), value: formatCurrency(perWeek(goal.monthlyRequired)) },
              whenFigure(goal, now),
            ]
        : [
            { label: t("goals.remaining"), value: formatCurrency(remaining) },
            { label: t("goals.yourPace"), value: pace ? formatCurrency(pace) : "—" },
            { label: t("goals.lastMove"), value: lastMoveValue },
          ]
      : [
          { label: t("goals.deposited").toLowerCase(), value: formatCurrency(goal.totalDeposited) },
          { label: t("goals.withdrawn").toLowerCase(), value: formatCurrency(goal.totalWithdrawn) },
          { label: t("goals.averagePerMonth"), value: pace ? formatCurrency(pace) : "—" },
        ];

  const deadline = toDate(goal.deadline);
  const subtitle = [
    isRecurring || !deadline ? getGoalTypeLabel(goal) : t("goals.deadlineOn", { date: formatDate(deadline) }),
    !isRecurring && goal.monthsLeft !== undefined && goal.monthsLeft > 0 ? t("goals.monthsLeftCount", { count: goal.monthsLeft }) : undefined,
  ]
    .filter(Boolean)
    .join(" · ");

  // Two tokens for one colour: the solid one draws, the `-text` one is the
  // readable version of it (green on white is 3.1:1 as text, fine as a stroke).
  const accent =
    goal.status === "behind" ? "--color-expense" : goal.status === "ahead" || goal.status === "completed" ? "--color-income" : isRecurring ? "--bs-primary" : "--color-goal";
  const accentText = accent === "--bs-primary" ? "--color-link" : `${accent}-text`;

  // The same figures the list rows print, from the same function.
  const { saved, target, pct } = goalHeadline(goal);
  const hasTarget = (isRecurring && targetAmount > 0) || (isTargetedGoal && !!goal.targetAmount);

  return {
    accent,
    accentText,
    statusLabel: goal.status ? getStatusConfig(goal.status).label : undefined,
    isPaused,
    isRecurring,
    isDone,
    saved,
    target,
    pct,
    hasTarget,
    subtitle,
    note,
    figures,
  };
}

// ─── Pieces ──────────────────────────────────────────────────────────────────

function StatusChip({ summary }: { summary: GoalSummary }) {
  const { t } = useTranslation();
  if (summary.isPaused) return <span className={`${styles.chip} ${styles.chipPaused}`}>{t("common.paused")}</span>;
  if (!summary.statusLabel) return null;
  return (
    <span className={styles.chip} style={{ color: `var(${summary.accentText})`, borderColor: `color-mix(in srgb, var(${summary.accent}) 40%, transparent)` }}>
      {summary.statusLabel}
    </span>
  );
}

// ─── The sheet behind a list row ─────────────────────────────────────────────

/** To read, and what can be done, one press further in. */
const VIEWS = ["goal", "actions"] as const;
export type GoalWindowView = (typeof VIEWS)[number];

/**
 * Everything about one goal — what a list row opens. It opens to be read; what can be done to it is another view of the same
 * window, behind «Ενέργειες». It stays open under what it opens (the deposit wizard, the history) and shows the new figures
 * when that closes.
 */
export function GoalDetailsModal({ goal, formatCurrency, onViewHistory, onAddDeposit, onWithdraw, onDelete, onEdit, onTogglePause, onEnd, onExpense, onReopen, onClose, onBack, opensOn }: GoalCardProps & {
  onClose: () => void;
  /** What it gave way to was cancelled: open it again, on this view. */
  onBack: (view: GoalWindowView) => void;
  opensOn?: GoalWindowView;
}) {
  const { t } = useTranslation();
  const { view, depth, setView, back, toActions } = useWindowViews(VIEWS, opensOn);
  // Money moved from its actions: back to the figures it changed.
  const [saved, setSaved] = useState(goal.totalSaved);
  if (saved !== goal.totalSaved) {
    setSaved(goal.totalSaved);
    setView("goal");
  }
  const summary = goalSummary(goal, formatCurrency);
  const why = useGoalWhy(goal.categoryId);
  const end = useGoalEnd(goal, formatCurrency);
  const spending = useGoalSpending(goal, formatCurrency);
  const spends = !!onExpense && !!spending?.full && !spending.cushion;
  const canEnd = !!onEnd && hasMoneyToEnd(goal);
  const figures = spends
    ? [
        { label: t("goalEnd.boxSaved"), value: formatCurrency(summary.saved), tone: undefined },
        { label: t("goalEnd.boxSpent"), value: formatCurrency(spending.spent), tone: undefined },
        { label: t("goals.boxLeft"), value: formatCurrency(spending.left), tone: undefined },
      ]
    : summary.figures;
  // The sheet gives way: the question, or the confirmation, is a dialog of its own. Cancelled there, it comes back.
  const leaveTo = (go: (goal: InvestmentGoalWithStats, back: () => void) => void) => () => {
    onClose();
    go(goal, () => onBack(view));
  };

  const takenWord = t(spending?.cushion ? "goalEnd.tookMoney" : "investments.withdraw");
  // Only your own money comes back out: what someone else paid was spent the day they paid.
  const takesOut = spending?.cushion && summary.isDone ? spending.left > 0 : !summary.isDone && ownSaved(goal) > 0;
  // What is done to it most, filled beside «Ενέργειες», where the rest are; none on an ended goal.
  const pressedMost = !summary.isDone ? (
    <ActionButton intent="add" onClick={() => onAddDeposit(goal)}>
      <FiPlus size={15} className="me-1" aria-hidden /> {t("goals.addShort")}
    </ActionButton>
  ) : spending?.cushion ? (
    takesOut && (
      <ActionButton intent="confirm" onClick={() => onWithdraw(goal)}>
        <FiMinus size={15} className="me-1" aria-hidden /> {takenWord}
      </ActionButton>
    )
  ) : spends ? (
    <ActionButton intent="add" onClick={leaveTo(onExpense)}>
      {t("goalEnd.addExpense")}
    </ActionButton>
  ) : (
    canEnd && (
      <ActionButton intent="confirm" onClick={leaveTo(onEnd)}>
        {t("goalEnd.title")}
      </ActionButton>
    )
  );
  const endsFromActions = canEnd && (spends || !summary.isDone || !!spending?.cushion);

  return (
    <Modal isOpen toggle={onClose} centered scrollable>
      <SteadyScreens step={view} depth={depth} />
      {view === "actions" ? (
        <>
          <ModalHeader toggle={onClose}>
            <ViewBack {...back} />
            {t("common.actions")}
          </ModalHeader>
          <ModalBody key="actions">
            {/* Whose they are: the title names the view. */}
            <p className="text-body-secondary mb-2">{goal.name}</p>
            <ActionList>
              {!summary.isDone && takesOut && <ActionRow icon={<FiMinus />} label={takenWord} line={t("goals.withdrawLine")} onClick={() => onWithdraw(goal)} />}
              {onExpense && !spends && canSpendFrom(goal) && <ActionRow icon={<FiCreditCard />} label={t("goalEnd.addExpense")} line={t("goalEnd.addExpenseLine")} onClick={leaveTo(onExpense)} />}
              {endsFromActions && <ActionRow icon={<FiHelpCircle />} label={t(spends ? "goalEnd.finished" : "goalEnd.title")} line={t("goalEnd.titleLine")} onClick={leaveTo(onEnd)} />}
              {/* A finished goal still edits — a raised target simply opens it again. */}
              {!end && <ActionRow icon={<FiEdit2 />} label={t("common.edit")} line={t("goals.editLine")} onClick={() => onEdit(goal)} />}
              {end && onReopen && <ActionRow icon={<FiCornerUpLeft />} label={t("goalEnd.reopen")} line={t("goalEnd.reopenLine")} onClick={leaveTo(onReopen)} />}
              {!summary.isDone && (
                <ActionRow
                  icon={goal.isActive ? <FiPause /> : <FiPlay />}
                  label={t(goal.isActive ? "goals.pause" : "goals.resume")}
                  line={t(goal.isActive ? "goals.pauseLine" : "goals.resumeLine")}
                  onClick={() => onTogglePause(goal)}
                />
              )}
              <DeleteButton row opensConfirm onClick={leaveTo(onDelete)} />
            </ActionList>
          </ModalBody>
        </>
      ) : (
      <>
      <ModalHeader toggle={onClose}>
        <span className="d-flex align-items-center gap-2">
          <span aria-hidden>{goal.icon ?? "🎯"}</span>
          {goal.name}
        </span>
      </ModalHeader>
      <ModalBody key="goal">
        <div className="d-flex align-items-center justify-content-between gap-2 mb-3">
          <span className="small text-body-secondary">{[why, end?.closedOn ?? summary.subtitle].filter(Boolean).join(" · ")}</span>
          <StatusChip summary={end || spending?.chip ? { ...summary, statusLabel: end?.chip ?? spending?.chip } : summary} />
        </div>

        <div className={styles.hero}>
          {summary.hasTarget && <ProgressRing pct={summary.pct} accent={summary.accent} size={92} stroke={9}><RollingFigure>{`${wholePercent(summary.pct)}%`}</RollingFigure></ProgressRing>}
          <div style={{ minWidth: 0 }}>
            <div className={styles.heroAmount}><RollingFigure>{formatCurrency(summary.saved)}</RollingFigure></div>
            <div className={styles.heroSub}>
              {summary.hasTarget
                ? [t("goals.ofTarget", { amount: formatCurrency(summary.target) }), summary.isRecurring ? undefined : toGo(goal, formatCurrency)]
                    .filter(Boolean)
                    .join(" · ")
                : t("investments.totalSaved")}
            </div>
            {(end || spending) && <div className={styles.heroNote}>{end?.account ?? spending?.title}</div>}
            {spending?.detail && <div className={styles.heroSub}>{spending.detail}</div>}
            {summary.note && (
              <div className={styles.heroNote} style={{ color: summary.note.tone }}>
                {summary.note.text}
              </div>
            )}
            {/* What someone else paid and you still owe them. */}
            {!!goal.covered?.length && (
              <div className="mt-2">
                <CoveredMark goal={goal} />
              </div>
            )}
          </div>
        </div>

        <GoalPlace goal={goal} formatCurrency={formatCurrency} className="mt-3" />

        {!end && <div className={styles.figures}>
          {figures.map((figure, index) => (
            <Fragment key={figure.label}>
              {index > 0 && <span className={styles.figureRule} />}
              <div className={styles.figure}>
                <div className={styles.figureValue} style={{ color: figure.tone }}>
                  <RollingFigure>{figure.value}</RollingFigure>
                </div>
                <div className={styles.figureLabel}>{figure.label}</div>
              </div>
            </Fragment>
          ))}
        </div>}

        {goal.notes && <p className={styles.notes}>{goal.notes}</p>}

        <ActionList className="mt-3" label={t("goals.history")}>
          <ActionRow icon={<FiClock />} label={t("goals.history")} line={t("goals.historyLine")} onClick={() => onViewHistory(goal)} />
        </ActionList>
      </ModalBody>
      <DialogFooter main>
        <ActionsButton {...toActions} />
        {pressedMost}
      </DialogFooter>
      </>
      )}
    </Modal>
  );
}
