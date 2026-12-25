// features/budget/investmentShared.tsx
// ─────────────────────────────────────────────────────────────────────────────
// Shared helpers + components used by BOTH InvestmentsPage and GoalsPage.
//
// File location:  src/features/budget/investmentShared.tsx
// ─────────────────────────────────────────────────────────────────────────────

import { FiCalendar, FiChevronRight, FiClock, FiDatabase, FiCornerUpLeft, FiCreditCard, FiEye, FiPause, FiPlay, FiTarget } from "react-icons/fi";
import type { IconType } from "react-icons";
import { Fragment, useMemo, useRef, useState, type CSSProperties } from "react";
import { Trans, useTranslation } from "react-i18next";
import { Card, CardBody, Modal, ModalBody, ModalFooter, ModalHeader } from "reactstrap";
import { ActionButton } from "../../../shared/buttons";
import type { InvestmentGoalWithStats, InvestmentContribution } from "../../../shared/types/IndexTypes";
import { useContributions } from "../useInvestments";
import { SkeletonRows } from "../../../shared/components/Skeletons";
import { PageWaiting } from "../../../shared/components/PageWaiting";
import { noAnswerYet, usePageLoad } from "../../../shared/hooks/usePageLoad";
import { MENU_DIVIDER, RowMenu } from "../../../shared/components/RowMenu";
import { useOfflineGuard } from "../../../shared/hooks/useOfflineGuard";
import { useRunOnce } from "../../../shared/hooks/useRunOnce";
import { usePendingRecords } from "../../../shared/hooks/usePendingRecords";
import i18n from "../../../i18n";
import { CoveredMark } from "./CoveredMark";
import { ownSaved } from "../goalHolding";
import { daysSinceContribution, formatDate, getGoalTypeLabel, getStatusConfig, goalHeadline, perWeek, projectedFinish, savingPace, toDate } from "./goalDisplay";
import { hasMoneyToEnd, useGoalEnd, useGoalSpending } from "./useGoalEnd";
import { GoalPartsSheet, PartStages } from "./GoalPartsSheet";
import { fillParts } from "../goalParts";
import { GoalDetailsModal } from "./GoalDetailsModal";
import partStyles from "./css/GoalParts.module.css";
import styles from "./css/GoalCard.module.css";
import { pourSize, tankLevels, useTankPlay, type PourSize } from "./tankPlay";
import type { GoalFlash } from "./useGoalFlash";
import { wholePercent } from "../../../shared/utils/rounding";
import { dateFormat } from "../../../shared/utils/dates";

// ─── Progress ring ────────────────────────────────────────────────────────────
// The share of the target, drawn once and read at a glance. It replaced a row
// of identical bordered boxes that reported figures without ever answering the
// question a savings goal raises: how far along am I, and will I get there.

function ProgressRing({ pct, accent, centre }: { pct: number; accent: string; centre: string }) {
  const size = 74;
  const stroke = 8;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const filled = Math.max(0, Math.min(pct, 100)) / 100;

  return (
    <div style={{ position: "relative", width: size, height: size, flexShrink: 0 }}>
      <svg width={size} height={size} style={{ transform: "rotate(-90deg)" }} aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke={`color-mix(in srgb, var(${accent}) var(--tone-track), transparent)`} strokeWidth={stroke} />
        {filled > 0 && (
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke={`var(${accent})`}
            strokeWidth={stroke}
            strokeLinecap="round"
            strokeDasharray={`${circumference * filled} ${circumference}`}
          />
        )}
      </svg>
      <span
        style={{
          position: "absolute",
          inset: 0,
          display: "grid",
          placeItems: "center",
          fontSize: "var(--fs-lead)",
          fontWeight: 650,
          color: "var(--color-text-primary)",
          fontVariantNumeric: "tabular-nums",
        }}
      >
        {centre}
      </span>
    </div>
  );
}

// ─── Foot figure ──────────────────────────────────────────────────────────────
// Three of these along the bottom, divided by rules rather than boxed. Boxes
// give every figure the same weight; rules let the numbers themselves carry it.

interface FigureProps {
  label: string;
  value: string;
  tone?: string;
}

function Figure({ label, value, tone }: FigureProps) {
  return (
    <div style={{ flex: 1, minWidth: 0, padding: "var(--space-2) 6px", textAlign: "center" }}>
      <p
        style={{
          margin: 0,
          fontSize: "var(--fs-text)",
          fontWeight: 650,
          color: tone ?? "var(--color-text-primary)",
          fontVariantNumeric: "tabular-nums",
          whiteSpace: "nowrap",
          overflow: "hidden",
          textOverflow: "ellipsis",
        }}
      >
        {value}
      </p>
      <p style={{ margin: "2px 0 0", fontSize: "var(--fs-caption)", lineHeight: 1.25, color: "var(--color-text-secondary)" }}>{label}</p>
    </div>
  );
}

const FIGURE_DIVIDER = <div style={{ width: 1, background: "var(--color-border-tertiary)", alignSelf: "stretch" }} />;

// ─── Money tile ───────────────────────────────────────────────────────────────
// A goal to reach once shows its money as three soft tiles — put in, left, the
// whole — each a small tank of its own colour with its icon above the figure.
// «Έβαλες» fills from the bottom as money goes in, «μένουν» starts full and
// drains as it shrinks, the whole is always full: the three read as one
// sentence before a figure is read.

type TileTone = "income" | "brand" | "invest" | "goal";

/** The tile's colour, and the readable lettering of it. */
const TILE_TONE: Record<TileTone, CSSProperties> = {
  income: { "--tile": "var(--color-income)", "--tile-text": "var(--color-income-text)" } as CSSProperties,
  brand: { "--tile": "var(--bs-primary)", "--tile-text": "var(--brand-text)" } as CSSProperties,
  invest: { "--tile": "var(--color-invest)", "--tile-text": "var(--color-invest-text)" } as CSSProperties,
  goal: { "--tile": "var(--color-goal)", "--tile-text": "var(--color-goal-text)" } as CSSProperties,
};

/**
 * What a tank does while a save plays (item 95, tankPlay.ts): money poured in
 * from the top with a splash and bubbles, a drain at the bottom, or a rise with
 * bubbles alone (what is left growing back after a withdrawal).
 */
type TileFx = "pour" | "drain" | "rise";

interface MoneyTileProps {
  label: string;
  value: string;
  icon: IconType;
  tone: TileTone;
  /** How full the tank is, 0–100. */
  level: number;
  /** While a save plays: the level it started from, and what the tank does. */
  from?: number;
  fx?: TileFx;
  /** One more per play, so its effects start afresh. */
  playKey?: number;
  /** The play scaled to the amount moved: the stream's width and length, the bubbles. */
  size?: PourSize;
}

const pct = (n: number) => Math.max(0, Math.min(n, 100));
const shareOf = (part: number, whole: number) => (whole > 0 ? (part / whole) * 100 : 0);

/** Up to five bubbles: where each rises, how big, and its turn (--i, spacing them out). */
const BUBBLES = [
  { "--x": "34%", "--d": "5px", "--i": 0 },
  { "--x": "58%", "--d": "4px", "--i": 1 },
  { "--x": "46%", "--d": "6px", "--i": 2 },
  { "--x": "24%", "--d": "4px", "--i": 3 },
  { "--x": "68%", "--d": "5px", "--i": 4 },
] as unknown as CSSProperties[];

function MoneyTile({ label, value, icon: Icon, tone, level, from, fx, playKey, size }: MoneyTileProps) {
  const fill = pct(level);
  // At either end there is no surface to ripple: a crest on an empty tank, or
  // one pressed against the lid of a full one, would only be noise.
  const surface = fill <= 0 ? "empty" : fill >= 100 ? "full" : "partial";
  return (
    <div className={styles.tile} data-tone={tone} data-surface={surface} data-fx={fx} style={{ ...TILE_TONE[tone], "--level": `${fill}%`, "--from": `${pct(from ?? level)}%`, ...(size && { "--pour-w": `${size.width}px`, "--pour-ms": `${size.ms}ms` }) } as CSSProperties}>
      {/* The liquid, its two waves on top (GoalCard.module.css), and while a save
          plays its splash, bubbles or drain — all behind the lettering. */}
      <span className={styles.liquid} aria-hidden>
        {fx && (
          <span key={playKey} className={styles.fx}>
            {fx === "pour" && <span className={styles.splash} />}
            {fx !== "drain" && BUBBLES.slice(0, size?.bubbles ?? 3).map((bubble, i) => <span key={i} className={styles.bubble} style={bubble} />)}
            {fx === "drain" && <span className={styles.drain} />}
          </span>
        )}
      </span>
      {/* The stream falls from the top of the tank; the fade is reduced motion's whole play. */}
      {fx === "pour" && <span key={`s${playKey}`} className={styles.stream} aria-hidden />}
      {fx && <span key={`f${playKey}`} className={styles.fade} data-way={fx === "drain" ? "down" : "up"} aria-hidden />}
      <Icon className={styles.tileIcon} aria-hidden />
      <p className={styles.tileValue}>{value}</p>
      <p className={styles.tileLabel}>{label}</p>
    </div>
  );
}

// ─── Parts at a glance ────────────────────────────────────────────────────────
// A goal made of parts says so on its card: one thin bar cut into its parts,
// each as wide as its «έως», solid up to its «από» and lighter above it — the
// same two stages the sheet it opens draws row by row.

function PartsGlance({ goal, onOpen }: { goal: InvestmentGoalWithStats; onOpen: () => void }) {
  const parts = goal.parts ?? [];
  const fills = fillParts(parts, goalHeadline(goal).saved);
  return (
    <button type="button" className={partStyles.glance} onClick={onOpen} aria-label={i18n.t("goals.partsShow", { name: goal.name })} title={i18n.t("goals.partsTitle")}>
      <span className={partStyles.glanceBar} aria-hidden>
        {fills.map(({ part, filled }) => (
          <span key={part.id} className={partStyles.glanceSeg} style={{ flexGrow: part.max }}>
            <PartStages min={part.min} max={part.max} filled={filled} />
          </span>
        ))}
      </span>
      <span className={partStyles.glanceLabel}>{i18n.t("goals.partsChip", { count: parts.length })}</span>
      <FiEye size={14} aria-hidden />
    </button>
  );
}

// ─── GoalCard ─────────────────────────────────────────────────────────────────

export interface GoalCardProps {
  goal: InvestmentGoalWithStats;
  onViewHistory: (goal: InvestmentGoalWithStats) => void;
  onAddDeposit: (goal: InvestmentGoalWithStats) => void;
  onWithdraw: (goal: InvestmentGoalWithStats) => void;
  onDelete: (goal: InvestmentGoalWithStats) => void;
  onEdit: (goal: InvestmentGoalWithStats) => void;
  onTogglePause: (goal: InvestmentGoalWithStats) => void;
  /** Asks what became of a savings goal's money (`GoalEndModal`). */
  onEnd?: (goal: InvestmentGoalWithStats) => void;
  /** One payment out of a goal that filled (`GoalExpenseModal`). */
  onExpense?: (goal: InvestmentGoalWithStats) => void;
  /** Opens an ended goal again. */
  onReopen?: (goal: InvestmentGoalWithStats) => void;
  formatCurrency: (n: number) => string;
  /** Whether this goal just saved (`useGoalFlash`): its card rings once. */
  flashed?: GoalFlash;
  /**
   * The page lists only paused ones («Σε παύση» picked in the status menu):
   * no veil, so they can be read — a grey band with the chip says it instead.
   */
  pausedView?: boolean;
}

export function GoalCard({ goal, onViewHistory, onAddDeposit, onWithdraw, onDelete, onEdit, onTogglePause, onEnd, onExpense, onReopen, formatCurrency, flashed, pausedView = false }: GoalCardProps) {
  // Read once per render: the pace and the projection are measured against it,
  // and two different "now"s inside one card would report two different days.
  const now = new Date();
  // A delete or a closing still on its way: faded, nothing on it pressable.
  const { busy, pendingClass } = usePendingRecords();

  const isTargetedGoal = goal.goalType === "targeted";
  const isRecurring = goal.targetPeriod === "monthly" || goal.targetPeriod === "yearly";
  const isYearly = goal.targetPeriod === "yearly";

  const st = goal.status ? getStatusConfig(goal.status) : null;
  const isPaused = !goal.isActive && !goal.isCompleted;
  // Among running cards a paused one sits under its veil, locked; listed with
  // only paused ones it is readable, its actions still cut to resume / view.
  const locked = isPaused && !pausedView;
  const end = useGoalEnd(goal, formatCurrency);
  const spending = useGoalSpending(goal, formatCurrency);
  /** Filled, and spent bit by bit from here on. */
  const spends = !!onExpense && !!spending?.full && !spending.cushion;
  const canEnd = !!onEnd && hasMoneyToEnd(goal);
  const endEntry = canEnd ? [{ label: i18n.t("goalEnd.title"), onSelect: () => onEnd(goal) }] : [];
  const pausedMenu = [
    { label: i18n.t("goals.history"), onSelect: () => onViewHistory(goal) },
    { label: i18n.t("goals.resume"), onSelect: () => onTogglePause(goal) },
    ...endEntry,
    MENU_DIVIDER,
    { label: i18n.t("common.delete"), onSelect: () => onDelete(goal), danger: true },
  ];
  const isEffectivelyCompleted = goal.isCompleted && goal.goalType !== "open_ended" && !isRecurring;
  // The goal's tanks (the three money tiles below): what they hold now.
  const inIt = goalHeadline(goal).saved;
  const tankTarget = useMemo(() => tankLevels(inIt, goal.targetAmount ?? 0), [inIt, goal.targetAmount]);
  const tilesRef = useRef<HTMLDivElement>(null);

  // ── Raw values ─────────────────────────────────────────────────────────────
  const arrears = goal.arrears ?? 0;
  const missedMonths = goal.missedMonths ?? 0;
  const periodSurplus = goal.periodSurplus ?? 0;
  const periodCredit = goal.periodCredit ?? 0;
  const targetAmount = goal.targetAmount ?? 0;
  const currentPeriodSaved = goal.currentPeriodSaved ?? 0; // clamped ≥ 0, display only
  const remaining = goal.remaining ?? 0;

  // ── Effective obligation for bar display ───────────────────────────────────
  // Credit silently reduces totalDue. We don't surface the credit number to the
  // user unless they haven't deposited anything this period yet (see isCreditCovered).
  const totalDue = Math.max(targetAmount - periodCredit, 0) + arrears;

  // ── State flags — all gated on status ─────────────────────────────────────
  // status from computeGoalStats is the single source of truth.
  // Raw arrears / periodSurplus can be non-zero at the same time (e.g. past miss
  // compensated by a big deposit this month), so we gate on status to avoid
  // showing contradictory UI.

  // Behind: past arrears still unresolved
  const hasDebt = arrears > 0 && goal.status === "behind";

  // Ahead: net-positive this period
  const isAhead = periodSurplus > 0 && goal.status === "ahead";

  // Credit-covered: month is fully covered by carryover AND the user has not
  // deposited anything this month yet. The moment they deposit, credit becomes
  // a silent background detail — we stop surfacing it.
  const isCreditCovered = periodCredit > 0 && !hasDebt && goal.status !== "behind" && remaining === 0 && currentPeriodSaved === 0;

  // Over-withdrawn: withdrawals pushed net negative without historical arrears
  const isWithdrawalDebt = !hasDebt && !isCreditCovered && !isAhead && goal.status === "behind" && remaining > 0;

  // ── Progress display percentage ────────────────────────────────────────────
  // totalDue already has credit baked in, so displayPct naturally reflects the
  // credit reduction without us needing to show a separate credit segment.
  const displayPct = totalDue > 0 ? Math.min((currentPeriodSaved / totalDue) * 100, 100) : goal.status !== "behind" ? 100 : 0;


  // Non-recurring pct (targeted goals)
  const pct = Math.min(goal.percentageReached ?? 0, 100);


  // StatCell and RecurringProgressBar are declared at module scope (below) so
  // React keeps their identity across renders instead of remounting them.

  // ── What the card says under the figure ────────────────────────────────────
  // One line, and it is the line worth reading: for a goal with a deadline it
  // is where the current pace actually lands, and for a recurring one it is how
  // this period stands. Everything else is a figure in the foot.

  const projection = projectedFinish(goal, now);
  const pace = savingPace(goal, now);
  const quietDays = daysSinceContribution(goal, now);

  const monthYear = (date: Date) => dateFormat("monthYearShort", i18n.resolvedLanguage ?? "en").format(date);

  const headline = (): { text: string; tone?: string } | undefined => {
    if (isRecurring) {
      if (hasDebt) return { text: `${formatCurrency(Math.max(totalDue - currentPeriodSaved, 0))} ${i18n.t("goals.stillOwed")}`, tone: "var(--color-expense-text)" };
      if (isCreditCovered) return { text: `${i18n.t("goals.coveredByCarryover")} · ${formatCurrency(periodCredit)}`, tone: "var(--color-income-text)" };
      if (isAhead) return { text: `${formatCurrency(periodSurplus)} ${i18n.t("goals.surplus").toLowerCase()}`, tone: "var(--color-income-text)" };
      if (isWithdrawalDebt) return { text: `${formatCurrency(remaining)} ${i18n.t("goals.stillOwed")}`, tone: "var(--color-expense-text)" };
      return undefined;
    }

    if (end) return { text: end.account };
    if (spending?.full || spending?.cushion) return { text: spending.title };
    if (isEffectivelyCompleted) return undefined;

    if (projection) {
      // Ahead or behind is already the chip in the band; the sentence saying
      // so again only made the card taller.
      if (goal.status === "ahead" || goal.status === "behind") return undefined;
      const when = i18n.t("goals.finishesIn", { month: monthYear(projection.date) });
      if (projection.monthsLate) return { text: `${when} · ${i18n.t("goals.monthsPastDeadline", { count: projection.monthsLate })}`, tone: "var(--color-expense-text)" };
      if (projection.monthsEarly) return { text: `${when} · ${i18n.t("goals.monthsToSpare", { count: projection.monthsEarly })}`, tone: "var(--color-income-text)" };
      return { text: when };
    }

    // Nothing in the pot yet: there is no rate to project from, and guessing
    // one would be the card inventing a date.
    if (isTargetedGoal && remaining > 0 && !pace) {
      return goal.monthlyRequired ? { text: i18n.t("goals.startWith", { amount: formatCurrency(perWeek(goal.monthlyRequired)) }) } : { text: i18n.t("goals.noPaceYet") };
    }
    return undefined;
  };

  const note = headline();

  // ── The three figures along the foot ───────────────────────────────────────
  const lastMoveValue = quietDays === undefined ? i18n.t("goals.neverShort") : i18n.t("goals.daysShort", { count: quietDays });

  const figures: FigureProps[] = isRecurring
    ? hasDebt
      ? [
          { label: i18n.t(isYearly ? "goals.yearsBehindCount" : "goals.monthsBehindCount", { count: missedMonths }), value: String(missedMonths), tone: "var(--color-expense-text)" },
          { label: i18n.t("goals.stillOwed"), value: formatCurrency(remaining), tone: "var(--color-expense-text)" },
          { label: i18n.t(isYearly ? "goals.thisYearShort" : "goals.thisMonthShort"), value: formatCurrency(currentPeriodSaved) },
        ]
      : [
          { label: i18n.t(isYearly ? "goals.thisYearShort" : "goals.thisMonthShort"), value: formatCurrency(currentPeriodSaved) },
          { label: i18n.t("goals.targetLabel").toLowerCase(), value: formatCurrency(targetAmount) },
          { label: i18n.t("goals.allTime"), value: formatCurrency(goal.totalSaved) },
        ]
    : isTargetedGoal
      ? // One figure to a cell. Two of them side by side — "€140.00 · €32.19/wk" —
        // ran past the third of a card each cell gets and were cut off mid-number,
        // which is worse than not showing them at all.
        goal.monthlyRequired !== undefined
        ? pace
          ? [
              { label: i18n.t("goals.aMonth"), value: formatCurrency(goal.monthlyRequired) },
              { label: i18n.t("goals.yourPace"), value: formatCurrency(pace), tone: pace < goal.monthlyRequired ? "var(--color-expense-text)" : "var(--color-income-text)" },
              { label: i18n.t("goals.lastMove"), value: lastMoveValue },
            ]
          : // Nothing saved yet, so a pace and a last deposit are both blank. What
            // helps here is the size of the thing to start, not two dashes.
            [
              { label: i18n.t("goals.aMonth"), value: formatCurrency(goal.monthlyRequired) },
              { label: i18n.t("goals.aWeek"), value: formatCurrency(perWeek(goal.monthlyRequired)) },
              { label: i18n.t("goals.monthsLeftShort", { count: goal.monthsLeft ?? 0 }), value: String(goal.monthsLeft ?? 0) },
            ]
        : [
            { label: i18n.t("goals.remaining"), value: formatCurrency(remaining) },
            { label: i18n.t("goals.yourPace"), value: pace ? formatCurrency(pace) : "—" },
            { label: i18n.t("goals.lastMove"), value: lastMoveValue },
          ]
      : [
          { label: i18n.t("goals.deposited").toLowerCase(), value: formatCurrency(goal.totalDeposited) },
          { label: i18n.t("goals.withdrawn").toLowerCase(), value: formatCurrency(goal.totalWithdrawn) },
          { label: i18n.t("goals.averagePerMonth"), value: pace ? formatCurrency(pace) : "—" },
        ];

  // ── Identity band ──────────────────────────────────────────────────────────
  const deadlineDate = toDate(goal.deadline);
  const bandSubtitle = end?.closedOn ?? [
    isRecurring || !deadlineDate ? getGoalTypeLabel(goal) : i18n.t("goals.deadlineOn", { date: formatDate(deadlineDate) }),
    !isRecurring && goal.monthsLeft !== undefined && goal.monthsLeft > 0 ? i18n.t("goals.monthsLeftCount", { count: goal.monthsLeft }) : undefined,
  ]
    .filter(Boolean)
    .join(" · ");

  // Two tokens for one colour, on purpose. The solid one is what the ring, the
  // band and the borders are drawn in; the `-text` one is the readable version
  // of the same colour, which matters in light mode where green on white
  // measures 3.1:1 as text and passes comfortably as a stroke.
  const accent =
    end?.back ? "--color-goal" : goal.status === "behind" ? "--color-expense" : goal.status === "ahead" || goal.status === "completed" ? "--color-income" : isRecurring ? "--bs-primary" : "--color-goal";
  const accentText = accent === "--bs-primary" ? "--color-link" : `${accent}-text`;

  const ringPct = isRecurring ? displayPct : pct;
  const hasRing = (isRecurring && targetAmount > 0) || (isTargetedGoal && !!goal.targetAmount);
  const heroAmount = isRecurring ? currentPeriodSaved : inIt;
  // A goal to reach once, with its amount: what is in it, of the whole, and what that leaves.
  // The card read top to bottom: the ring, with what to do about it and what it
  // asks a month and a week beside it; when it is due; and its money in three boxes —
  // put in, what is left, the whole. Its figures used to share a line with
  // their «από» and «μένουν» and wrapped into prose on a narrow card. Each is a
  // tile of its own colour — green what is in, blue what is left (green once
  // nothing is), violet the whole — so they catch the eye before they are read.
  const reachOnce = !isRecurring && isTargetedGoal && !!goal.targetAmount;
  // The two tanks' levels are shares of the whole: what is in, and what is
  // left (the whole less what is in) — connected vessels, one fills as the
  // other drains. A deposit or withdrawal plays once its dialog has gone
  // (tankPlay.ts); until then the card holds the old levels.
  const tank = useTankPlay(goal.id, tankTarget, tilesRef);
  const size = tank.play ? pourSize(tank.share) : undefined;
  const fxOf = (forIn: boolean): TileFx | undefined => (tank.play === "in" ? (forIn ? "pour" : "drain") : tank.play === "out" ? (forIn ? "drain" : "rise") : undefined);
  const moneyTiles: MoneyTileProps[] | undefined = reachOnce
    ? [
        { label: i18n.t(spends ? "goalEnd.boxSaved" : "goals.boxIn"), value: formatCurrency(inIt), icon: FiDatabase, tone: "income", level: tank.levels.in, from: tank.from.in, fx: fxOf(true), playKey: tank.key, size },
        end
          ? {
              // Ended: where it went, in the place of what is left.
              label: i18n.t(end.back ? "goalEnd.boxBack" : "goalEnd.boxSpent"),
              value: formatCurrency(end.back ? (goal.ended?.saved ?? 0) : end.spent),
              icon: end.back ? FiCornerUpLeft : FiCreditCard,
              tone: "brand",
              level: Math.min(((end.back ? (goal.ended?.saved ?? 0) : end.spent) / (goal.targetAmount || 1)) * 100, 100),
            }
          : spends
          ? { label: i18n.t("goalEnd.boxSpent"), value: formatCurrency(spending.spent), icon: FiCreditCard, tone: "goal", level: shareOf(spending.spent, inIt) }
          : {
          label: i18n.t("goals.boxLeft"),
          value: formatCurrency(Math.max(remaining, 0)),
          icon: FiClock,
          tone: remaining <= 0 ? "income" : "brand",
          level: tank.levels.left,
          from: tank.from.left,
          fx: fxOf(false),
          playKey: tank.key,
          size,
        },
        // The whole: full and still. Spent from, what is left matters more.
        spends
          ? { label: i18n.t("goals.boxLeft"), value: formatCurrency(spending.left), icon: FiClock, tone: "brand", level: shareOf(spending.left, inIt) }
          : { label: i18n.t("goals.boxTarget"), value: formatCurrency(goal.targetAmount ?? 0), icon: FiTarget, tone: "invest", level: tank.levels.total },
      ]
    : undefined;
  const askLines =
    reachOnce && goal.monthlyRequired
      ? [
          { label: i18n.t("goals.infoMonth"), value: formatCurrency(goal.monthlyRequired) },
          { label: i18n.t("goals.infoWeek"), value: formatCurrency(perWeek(goal.monthlyRequired)) },
        ]
      : [];
  const [partsOpen, setPartsOpen] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const heroSubtitle = isRecurring
    ? i18n.t("goals.ofTarget", { amount: formatCurrency(targetAmount) })
    : goal.targetAmount
      ? [i18n.t("goals.ofTarget", { amount: formatCurrency(goal.targetAmount) }), remaining > 0 ? i18n.t("goals.leftToGo", { amount: formatCurrency(remaining) }) : undefined].filter(Boolean).join(" · ")
      : i18n.t("investments.totalSaved");

  return (
    <Card
      data-tour="goal-card"
      className={`mb-3 h-100 ${flashed?.(goal.id, "card") ?? ""} ${pendingClass("investmentGoals", goal.id)}`}
      aria-busy={busy("investmentGoals", goal.id) || undefined}
      style={{
        border: "1px solid var(--color-border-tertiary)",
        borderRadius: "var(--radius-card)",
        boxShadow: "none",
        // Deliberately not `overflow: hidden`. Clipping tidies the band's
        // corners and takes the row menu with it: the dropdown opened inside
        // the card and was cut off at its edge.
        // The paused veil is laid over the whole card.
        position: "relative",
        display: "flex",
        flexDirection: "column",
      }}
    >
      {/* Everything on the card. Under the paused veil it is inert: no tap,
          no tab stop, nothing read out — the veil says what it is. */}
      <div className={styles.cardInner} inert={locked || undefined} aria-hidden={locked || undefined}>
      {/* ── Identity band ─────────────────────────────────────────────────── */}
      {/* A deep, saturated step of the card's tone. The strengths are on the
          tone scale (index.css), the drawing in GoalCard.module.css. Paused,
          it greys out and says so. */}
      <div
        className={styles.band}
        data-tone={isPaused ? "paused" : accent === "--bs-primary" ? "brand" : undefined}
        style={{ "--band": `var(${accent})`, "--band-chip-text": `var(${accentText})` } as CSSProperties}
      >
        <span className={styles.bandIcon}>{goal.icon ?? "💰"}</span>

        {/* The name alone in the band, across all of it; the deadline it once
            shared the band with is in the body. */}
        <p className={styles.bandName}>{goal.name}</p>

        <div className="d-flex align-items-center gap-2" style={{ flexShrink: 0 }}>
          {isPaused ? (
            <span className={styles.pausedChip} data-testid="goal-paused-chip">
              <FiPause aria-hidden /> {i18n.t("common.paused")}
            </span>
          ) : (
            /* The status chip on the card's surface, in the tone's readable ink. */
            (end || spending?.chip || st) && <span className={styles.bandChip}>{end?.chip ?? spending?.chip ?? st?.label}</span>
          )}
          <RowMenu
            label={goal.name}
            className={styles.bandMenu}
            entries={
              isPaused
                ? pausedMenu
                : end
                ? [
                    ...(onReopen ? [{ label: i18n.t("goalEnd.reopen"), onSelect: () => onReopen(goal) }, MENU_DIVIDER] : []),
                    { label: i18n.t("common.delete"), onSelect: () => onDelete(goal), danger: true },
                  ]
                : [
                    { label: i18n.t("common.edit"), onSelect: () => onEdit(goal) },
                    { label: i18n.t("goals.pause"), onSelect: () => onTogglePause(goal), disabled: isEffectivelyCompleted },
                    // Spent bit by bit, its foot has the two buttons for that: the history comes here.
                    ...(spends ? [{ label: i18n.t("goals.history"), onSelect: () => onViewHistory(goal) }] : endEntry),
                    MENU_DIVIDER,
                    { label: i18n.t("common.delete"), onSelect: () => onDelete(goal), danger: true },
                  ]
            }
          />
        </div>
      </div>

      {/* ── The figure, and where it is going ─────────────────────────────── */}
      <CardBody style={{ padding: "14px 14px 10px", flex: "1 1 auto", display: "flex", flexDirection: "column", gap: 12 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
          {hasRing && <ProgressRing pct={ringPct} accent={accent} centre={`${wholePercent(ringPct)}%`} />}
          <div style={{ minWidth: 0, flex: 1 }}>
            {reachOnce ? null : (
              <>
                <p
                  style={{
                    margin: 0,
                    fontSize: "var(--stat-tile-figure-size)",
                    fontWeight: 650,
                    letterSpacing: "-0.02em",
                    lineHeight: 1.1,
                    color: "var(--color-text-primary)",
                    fontVariantNumeric: "tabular-nums",
                  }}
                >
                  {formatCurrency(heroAmount)}
                </p>
                <p style={{ margin: "3px 0 0", fontSize: "var(--fs-text)", color: "var(--color-text-secondary)", fontVariantNumeric: "tabular-nums" }}>{heroSubtitle}</p>
              </>
            )}
            {note && <p style={{ margin: reachOnce ? 0 : "8px 0 0", fontSize: "var(--fs-text)", fontWeight: 600, color: note.tone ?? "var(--color-text-primary)" }}>{note.text}</p>}
            {(spending?.detail || (!spending?.full && spending?.line)) && <p style={{ margin: note ? "2px 0 0" : 0, fontSize: "var(--fs-small)", color: "var(--color-text-secondary)", fontVariantNumeric: "tabular-nums" }}>{spending.detail ?? spending.line}</p>}
            {/* What someone else paid and is still owed to them: a line of words beside the ring, above the figures. */}
            <div style={{ marginTop: note ? 6 : 0 }}>
              <CoveredMark goal={goal} variant="text" />
            </div>
            {/* What it asks a month and a week, beside the ring where there is room — the card stays short. */}
            {askLines.length > 0 && (
              <dl className={styles.askList}>
                {askLines.map((line) => (
                  <div key={line.label}>
                    <dt>{line.label}</dt>
                    <dd>{line.value}</dd>
                  </div>
                ))}
              </dl>
            )}
          </div>
        </div>

        {goal.notes && <p style={{ fontSize: "var(--fs-small)", color: "var(--color-text-secondary)", fontStyle: "italic", margin: 0 }}>{goal.notes}</p>}

        {/* When it is due and how long that leaves — or, without a date, what
            kind of goal it is — on a row of its own across the card, not
            squeezed into the column beside the ring. Last in the body and
            pushed to its foot, so a card stretched to its row's height keeps
            the room above the date rather than an empty band under it. */}
        {/* The deadline opens the goal's details — the sheet a row of the list opens. */}
        {/* Paused, the details sheet (which deposits and edits) is not offered. */}
        <button type="button" className={styles.deadline} style={{ marginTop: "auto" }} disabled={isPaused} onClick={() => setDetailsOpen(true)} aria-label={i18n.t("goals.openDetails", { name: goal.name })}>
          {!isRecurring && deadlineDate && <FiCalendar aria-hidden />}
          <span>{bandSubtitle}</span>
          <FiChevronRight className={styles.deadlineMore} aria-hidden />
        </button>

        {/* A goal written as its parts: how many, and how far each has come — it opens them. */}
        {goal.parts && goal.parts.length > 0 && <PartsGlance goal={goal} onOpen={() => setPartsOpen(true)} />}

        {/* ── Its money: three tiles ───────────────────────────────────────── */}
        {moneyTiles && (
          <div ref={tilesRef} className={styles.tiles} data-move={tank.play ?? undefined}>
            {moneyTiles.map((tile) => (
              <MoneyTile key={tile.label} {...tile} />
            ))}
          </div>
        )}
      </CardBody>

      {/* ── Three figures, divided by rules ───────────────────────────────── */}
      {!moneyTiles && (
        <div style={{ display: "flex", borderTop: "1px solid var(--color-border-tertiary)", background: "color-mix(in srgb, var(--color-text-primary) 3%, transparent)" }}>
          {figures.map((figure, index) => (
            <Fragment key={figure.label}>
              {index > 0 && FIGURE_DIVIDER}
              <Figure {...figure} />
            </Fragment>
          ))}
        </div>
      )}

      {/* ── Actions ───────────────────────────────────────────────────────── */}
      {/* Paused: nothing goes in or out — resume, or look at its history. */}
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, padding: "var(--space-3) 14px", borderTop: "1px solid var(--color-border-tertiary)" }}>
        {isPaused && (
          <ActionButton size="sm" intent="confirm" style={{ flex: "1 1 auto", minWidth: 96 }} onClick={() => onTogglePause(goal)}>
            <FiPlay aria-hidden /> {i18n.t("goals.resume")}
          </ActionButton>
        )}
        {!isPaused && !isEffectivelyCompleted && (
          <ActionButton size="sm" intent="add" style={{ flex: "1 1 auto", minWidth: 96 }} onClick={() => onAddDeposit(goal)}>
            {i18n.t("investments.addDeposit")}
          </ActionButton>
        )}
        {!isPaused && ownSaved(goal) > 0 && (!isEffectivelyCompleted || spending?.cushion) && (
          <ActionButton size="sm" intent="secondary" style={{ flex: "1 1 auto", minWidth: 84 }} onClick={() => onWithdraw(goal)}>
            {i18n.t(spending?.cushion ? "goalEnd.tookMoney" : "investments.withdraw")}
          </ActionButton>
        )}
        {spends && (
          <ActionButton size="sm" intent="add" style={{ flex: "1 1 auto", minWidth: 96 }} onClick={() => onExpense(goal)}>
            {i18n.t("goalEnd.addExpense")}
          </ActionButton>
        )}
        {spends && canEnd && (
          <ActionButton size="sm" intent="secondary" style={{ flex: "1 1 auto", minWidth: 96 }} onClick={() => onEnd(goal)}>
            {i18n.t("goalEnd.finished")}
          </ActionButton>
        )}
        {isEffectivelyCompleted && !spends && !spending?.cushion && canEnd && (
          <ActionButton size="sm" intent="confirm" style={{ flex: "1 1 auto", minWidth: 96 }} onClick={() => onEnd(goal)}>
            {i18n.t("goalEnd.title")}
          </ActionButton>
        )}
        {!spends && (
          <ActionButton size="sm" intent="secondary" style={{ flex: "1 1 auto", minWidth: 78 }} onClick={() => onViewHistory(goal)}>
            {i18n.t("goals.history")}
          </ActionButton>
        )}
      </div>
      </div>
      {/* Paused, among running ones: a frosted veil over the whole card. It
          takes every tap (the card under it is inert) and offers one thing
          only: «Συνέχιση». No «⋯», no other action. */}
      {locked && (
        <div className={styles.pausedVeil} role="group" aria-label={i18n.t("goals.pausedCard", { name: goal.name })} data-testid="goal-paused-veil">
          <span className={styles.pausedChip}>
            <FiPause aria-hidden /> {i18n.t("common.paused")}
          </span>
          <ActionButton size="sm" intent="confirm" onClick={() => onTogglePause(goal)} aria-label={`${i18n.t("goals.resume")} · ${goal.name}`}>
            <FiPlay aria-hidden /> {i18n.t("goals.resume")}
          </ActionButton>
        </div>
      )}
      {detailsOpen && (
        <GoalDetailsModal
          goal={goal}
          formatCurrency={formatCurrency}
          onViewHistory={onViewHistory}
          onAddDeposit={onAddDeposit}
          onWithdraw={onWithdraw}
          onDelete={onDelete}
          onEdit={onEdit}
          onTogglePause={onTogglePause}
          onEnd={onEnd}
          onExpense={onExpense}
          onReopen={onReopen}
          onClose={() => setDetailsOpen(false)}
        />
      )}
      {partsOpen && goal.parts && <GoalPartsSheet name={goal.name} parts={goal.parts} saved={inIt} formatCurrency={formatCurrency} onClose={() => setPartsOpen(false)} />}
    </Card>
  );
}

// ─── DeleteConfirmModal ───────────────────────────────────────────────────────

export function DeleteConfirmModal({ goal, isDeleting, onConfirm, onClose }: { goal: InvestmentGoalWithStats; isDeleting: boolean; onConfirm: () => void | Promise<unknown>; onClose: () => void }) {
  const deleteGuard = useOfflineGuard("delete");
  const { t } = useTranslation();
  // Runs once; nothing here closes or presses again until the delete answers.
  const [run, running] = useRunOnce();
  const working = running || isDeleting;
  const close = () => {
    if (!working) onClose();
  };

  return (
    <Modal isOpen toggle={close} centered size="sm" backdrop={working ? "static" : true} keyboard={!working}>
      <ModalHeader toggle={working ? undefined : close}>{t("common.delete")}</ModalHeader>
      <ModalBody>
        <p style={{ fontSize: "var(--fs-lead)", margin: 0 }}>
          {/* The name goes in as an element, not as a value, so whatever the
              user typed is never read as markup. */}
          <Trans
            i18nKey="investments.deleteConfirm"
            components={{
              name: (
                <strong>
                  {goal.icon} {goal.name}
                </strong>
              ),
            }}
          />
        </p>
        <p style={{ fontSize: "var(--fs-text)", color: "var(--color-text-secondary)", marginTop: 8, marginBottom: 0 }}>{t("investments.deleteWarning")}</p>
        {deleteGuard.locked && (
          <p style={{ fontSize: "var(--fs-small)", color: "var(--color-text-secondary)", marginTop: 8, marginBottom: 0 }}>{deleteGuard.reason}</p>
        )}
      </ModalBody>
      <ModalFooter>
        <ActionButton intent="cancel" onClick={close} disabled={working}>
          {t("common.cancel")}
        </ActionButton>
        <ActionButton intent="destroy" onClick={() => void run(onConfirm)} disabled={working || deleteGuard.locked} aria-busy={working || undefined}>
          {working ? t("common.deleting") : t("common.delete")}
        </ActionButton>
      </ModalFooter>
    </Modal>
  );
}

// ─── HistoryModal ─────────────────────────────────────────────────────────────

type HistoryTab = "all" | "deposits" | "withdrawals";

const historyTabLabel = (tab: HistoryTab): string =>
  i18n.t(tab === "all" ? "investments.historyTabAll" : tab === "deposits" ? "investments.historyTabDeposits" : "investments.historyTabWithdrawals");

const HISTORY_EMPTY_KEYS: Record<HistoryTab, string> = {
  all: "investments.noContributionsYet",
  deposits: "investments.noDepositsYet",
  withdrawals: "investments.noWithdrawalsYet",
};

function HistorySummaryBar({
  totalDeposited,
  totalWithdrawn,
  totalSaved,
  formatCurrency,
}: {
  totalDeposited: number;
  totalWithdrawn: number;
  totalSaved: number;
  formatCurrency: (n: number) => string;
}) {
  const cells = [
    { label: i18n.t("goals.deposited"), value: formatCurrency(totalDeposited), color: "var(--color-income)" },
    { label: i18n.t("goals.withdrawn"), value: formatCurrency(totalWithdrawn), color: "var(--color-expense)" },
    { label: i18n.t("goals.netSaved"), value: formatCurrency(totalSaved), color: "var(--color-text-primary)" },
  ];
  return (
    <div style={{ display: "flex", borderBottom: "0.5px solid var(--color-border-tertiary)" }}>
      {cells.map((c, i) => (
        <div key={c.label} style={{ flex: 1, textAlign: "center", padding: "10px var(--space-2)", borderLeft: i > 0 ? "0.5px solid var(--color-border-tertiary)" : "none" }}>
          <p style={{ fontSize: "var(--fs-caption)", fontWeight: 500, letterSpacing: "0.06em", textTransform: "uppercase", color: "var(--color-text-secondary)", margin: "0 0 2px" }}>{c.label}</p>
          <p style={{ fontSize: "var(--fs-lead)", fontWeight: 600, margin: 0, color: c.color }}>{c.value}</p>
        </div>
      ))}
    </div>
  );
}

function HistoryTabBar({ active, counts, onChange }: { active: HistoryTab; counts: Record<HistoryTab, number>; onChange: (tab: HistoryTab) => void }) {
  return (
    <div style={{ display: "flex", borderBottom: "0.5px solid var(--color-border-tertiary)" }}>
      {(["all", "deposits", "withdrawals"] as HistoryTab[]).map((tab) => {
        const isActive = active === tab;
        return (
          <button
            key={tab}
            onClick={() => onChange(tab)}
            style={{
              flex: 1,
              fontSize: "var(--fs-small)",
              fontWeight: isActive ? 600 : 400,
              padding: "var(--space-2) 0",
              textAlign: "center",
              background: "none",
              border: "none",
              borderBottom: isActive ? "2px solid var(--bs-primary)" : "2px solid transparent",
              color: isActive ? "var(--color-text-primary)" : "var(--color-text-secondary)",
              cursor: "pointer",
              transition: "color 0.15s",
            }}
          >
            {historyTabLabel(tab)}
            <span style={{ marginLeft: 5, fontSize: "var(--fs-caption)", color: isActive ? "var(--bs-primary)" : "var(--color-text-secondary)" }}>({counts[tab]})</span>
          </button>
        );
      })}
    </div>
  );
}

function ContributionRow({ contribution, formatCurrency }: { contribution: InvestmentContribution; formatCurrency: (n: number) => string }) {
  const isDeposit = contribution.contributionType === "deposit";
  const color = isDeposit ? "var(--color-income)" : "var(--color-expense)";
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "var(--space-2) var(--space-4)", borderBottom: "0.5px solid var(--color-border-tertiary)" }}>
      <div style={{ width: 7, height: 7, borderRadius: "var(--radius-round)", background: color, flexShrink: 0 }} />
      <span style={{ fontSize: "var(--fs-small)", color: "var(--color-text-secondary)", whiteSpace: "nowrap", minWidth: 88 }}>{formatDate(toDate(contribution.date))}</span>
      <span title={contribution.notes} style={{ fontSize: "var(--fs-small)", color: "var(--color-text-secondary)", flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
        {contribution.notes || "—"}
      </span>
      <span style={{ fontSize: "var(--fs-text)", fontWeight: 600, color, flexShrink: 0 }}>
        {isDeposit ? "+" : "−"}
        {formatCurrency(contribution.amount)}
      </span>
    </div>
  );
}

export function HistoryModal({ goal, onClose, formatCurrency }: { goal: InvestmentGoalWithStats; onClose: () => void; formatCurrency: (n: number) => string }) {
  const { t } = useTranslation();
  const [activeTab, setActiveTab] = useState<HistoryTab>("all");
  const contributionsQuery = useContributions(goal.id);
  const { data: contributions = [] } = contributionsQuery;
  // Never «no deposits» before they have come: the skeleton for a few seconds, then a quiet line (`usePageLoad`).
  const load = usePageLoad(noAnswerYet(contributionsQuery));
  const isLoading = load !== "ready";

  const sorted = [...contributions].sort((a, b) => toDate(b.date)!.getTime() - toDate(a.date)!.getTime());
  const deposits = sorted.filter((c) => c.contributionType === "deposit");
  const withdrawals = sorted.filter((c) => c.contributionType === "withdrawal");

  const counts: Record<HistoryTab, number> = { all: sorted.length, deposits: deposits.length, withdrawals: withdrawals.length };
  const filtered = activeTab === "deposits" ? deposits : activeTab === "withdrawals" ? withdrawals : sorted;

  return (
    <Modal isOpen toggle={onClose} centered size="md">
      <ModalHeader toggle={onClose}>
        {i18n.t("investments.historyTitle", { icon: goal.icon ?? "", name: goal.name })}
      </ModalHeader>
      <ModalBody style={{ padding: 0 }}>
        <HistorySummaryBar totalDeposited={goal.totalDeposited} totalWithdrawn={goal.totalWithdrawn} totalSaved={goal.totalSaved} formatCurrency={formatCurrency} />
        <HistoryTabBar active={activeTab} counts={counts} onChange={setActiveTab} />

        {load === "loading" ? (
          <div style={{ padding: "var(--space-4)" }}>
            <SkeletonRows count={4} />
          </div>
        ) : load === "waiting" ? (
          <PageWaiting />
        ) : filtered.length === 0 ? (
          <p style={{ color: "var(--color-text-secondary)", textAlign: "center", padding: "var(--space-6) 0", fontSize: "var(--fs-text)", margin: 0 }}>
            {t(HISTORY_EMPTY_KEYS[activeTab])}
          </p>
        ) : (
          <div
            style={{
              maxHeight: 300,
              overflowY: "auto",
              background: `linear-gradient(var(--surface-raised) 30%, transparent), linear-gradient(transparent, var(--surface-raised) 70%) bottom, linear-gradient(color-mix(in srgb, var(--text) 5%, transparent), transparent), linear-gradient(transparent, color-mix(in srgb, var(--text) 5%, transparent)) bottom`,
              backgroundRepeat: "no-repeat",
              backgroundSize: "100% 20px, 100% 20px, 100% 7px, 100% 7px",
              backgroundAttachment: "local, local, scroll, scroll",
            }}
          >
            {filtered.map((c) => (
              <ContributionRow key={c.id} contribution={c} formatCurrency={formatCurrency} />
            ))}
          </div>
        )}

        {!isLoading && filtered.length > 0 && (
          <p
            style={{
              fontSize: "var(--fs-caption)",
              color: "var(--color-text-secondary)",
              textAlign: "center",
              padding: "6px 0 var(--space-2)",
              margin: 0,
              borderTop: "0.5px solid var(--color-border-tertiary)",
            }}
          >
            {t("transactions.transactionCount", { count: filtered.length })}
          </p>
        )}
      </ModalBody>
      <ModalFooter style={{ padding: "10px var(--space-4)" }}>
        <ActionButton intent="cancel" size="sm" onClick={onClose}>
          {t("common.close")}
        </ActionButton>
      </ModalFooter>
    </Modal>
  );
}
