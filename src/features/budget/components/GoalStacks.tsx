import { memo, useMemo, useState } from "react";
import { FiChevronDown, FiPlus } from "react-icons/fi";
import { useTranslation } from "react-i18next";
import { useLocalStorage } from "../../../shared/hooks/useLocalStorage";
import { formatDate, getStatusConfig, goalHeadline, relativeToNow, toDate } from "./goalDisplay";
import styles from "./css/GoalStacks.module.css";
import type { GoalGroup } from "./goalGrouping";
import type { GoalCardProps } from "./InvestmentsShared";
import { usePendingRecords } from "../../../shared/hooks/usePendingRecords";
import { GoalDetailsModal } from "./GoalDetailsModal";
import { CoveredMark } from "./CoveredMark";
import { useGoalEnd, useGoalSpending } from "./useGoalEnd";
import type { InvestmentGoalStatus, InvestmentGoalWithStats } from "../../../shared/types/IndexTypes";
import { wholePercent } from "../../../shared/utils/rounding";
import { startOfDay } from "../../../shared/utils/dates";

// One line per goal, stacked under the horizon it belongs to.
//
// The same data as the cards and the same actions behind them — this is a
// second reading of the list, not a second version of it.

/** The status colours, as the tokens rather than Bootstrap's own. */
const STATUS_TONE: Record<InvestmentGoalStatus, string> = {
  on_track: "var(--color-income)",
  ahead: "var(--color-invest)",
  behind: "var(--color-expense)",
  completed: "var(--color-text-secondary)",
};

type RowActions = Omit<GoalCardProps, "goal"> & {
  /** Asks a goal that was never asked what it is for. */
  onPickWhy?: (goal: InvestmentGoalWithStats) => void;
};

// Memoised, now that the handlers above hold still: a row redraws when its own
// goal changes and not because someone typed a letter in the search box.
const GoalRow = memo(function GoalRow(props: RowActions & { goal: InvestmentGoalWithStats }) {
  const { goal, formatCurrency, onAddDeposit, onPickWhy } = props;
  const { t } = useTranslation();
  // The row is the way in: tapped, it opens the goal's sheet, where every action is.
  const [open, setOpen] = useState(false);
  const now = new Date();

  // `||`, not `??`: a goal saved with an empty colour drew an empty bar.
  const accent = goal.color || "var(--color-invest)";
  // The same two figures the card puts in its ring, from the same function —
  // a row that measured a monthly goal against its lifetime total would read
  // 1,200% beside a card reading 62%.
  const { saved, target, pct } = goalHeadline(goal);
  // A delete or a closing still on its way: faded, nothing on it pressable.
  const { busy, pendingClass } = usePendingRecords();

  const deadline = toDate(goal.deadline);
  const end = useGoalEnd(goal, formatCurrency);
  const spending = useGoalSpending(goal, formatCurrency);
  // Midnight today, built rather than set: `setHours` would move `now` itself,
  // and everything read after it would be measured from a different moment.
  const startOfToday = startOfDay(now);
  const overdue = !!deadline && !goal.isCompleted && deadline.getTime() < startOfToday.getTime();
  const status = goal.status ? getStatusConfig(goal.status) : null;
  const isRecurring = goal.targetPeriod === "monthly" || goal.targetPeriod === "yearly";
  const isDone = goal.isCompleted && goal.goalType !== "open_ended" && !isRecurring;

  return (
    <>
    <div
      className={`${styles.row} ${props.flashed?.(goal.id, "row") ?? ""} ${pendingClass("investmentGoals", goal.id)}`}
      aria-busy={busy("investmentGoals", goal.id) || undefined}
      role="button"
      tabIndex={0}
      aria-label={t("goals.openDetails", { name: goal.name })}
      onClick={() => setOpen(true)}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget) return;
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          setOpen(true);
        }
      }}
    >
      <span className={styles.icon} style={{ background: `color-mix(in srgb, ${accent} 14%, transparent)` }} aria-hidden>
        {goal.icon ?? "🎯"}
      </span>

      <div className={styles.main}>
        <div className={styles.name}>
          {goal.status && <span className={styles.dot} style={{ background: STATUS_TONE[goal.status] }} title={status?.label} />}
          {goal.name}
        </div>
        {/* Only what the heading above does not already say. On the goals
            screen every row is a targeted goal and on the investments screen
            the stack is named after the kind, so printing the type on every
            line was a word of furniture per row. */}
        <div className={`${styles.meta} ${overdue ? styles.metaLate : ""}`}>
          {end
            ? `${end.chip} · ${end.closedOn}`
            : spending?.full && spending.chip
            ? `${spending.chip} · ${spending.line ?? spending.detail ?? spending.title}`
            : isRecurring
            ? t(goal.targetPeriod === "yearly" ? "goals.thisYearShort" : "goals.thisMonthShort")
            : deadline
              ? `${formatDate(deadline)} · ${relativeToNow(deadline, now)}`
              : (goal.notes ?? "")}
        </div>
        {!spending?.full && spending && <div className={styles.meta}>{spending.line ?? spending.title}</div>}
        <CoveredMark goal={goal} compact />
        {onPickWhy && (
          <button
            type="button"
            className={styles.why}
            onClick={(event) => {
              event.stopPropagation();
              onPickWhy(goal);
            }}
          >
            {t("goals.wizard.title_why")} ›
          </button>
        )}
      </div>

      {/* How much, and how far — the two things a list is read for. The pace
          and the rest are in the sheet the row opens. */}
      <div className={styles.side}>
        <div className={styles.amount}>
          {formatCurrency(saved)}
          {target > 0 && <span> / {formatCurrency(target)}</span>}
        </div>
        {target > 0 && (
          <div className={styles.bar}>
            <span className={styles.track}>
              <span className={styles.fill} style={{ width: `${pct}%`, background: accent }} />
            </span>
            <span className={styles.pct}>{wholePercent(pct)}%</span>
          </div>
        )}
      </div>

      <div className={styles.menu}>
        {/* The one action worth a button of its own; the rest are in the sheet
            the row opens. Alone, it has room to be hit — beside the "⋯" the
            two were a few pixels apart. */}
        {!isDone && (
          <button
            type="button"
            className={styles.quickAdd}
            onClick={(event) => {
              event.stopPropagation();
              onAddDeposit(goal);
            }}
            aria-label={`${t("investments.addDeposit")} — ${goal.name}`}
            title={t("investments.addDeposit")}
          >
            <FiPlus size={17} />
          </button>
        )}
      </div>
    </div>
    {open && <GoalDetailsModal {...props} onClose={() => setOpen(false)} onBack={() => setOpen(true)} />}
    </>
  );
});

function Stack({ group, actions, storageKey }: { group: GoalGroup; actions: RowActions; storageKey: string }) {
  const { t } = useTranslation();
  // Collapsed stacks are remembered per stack and per screen: someone who never
  // wants to see "Later" should not have to shut it again every visit.
  const [shut, setShut] = useLocalStorage<boolean>(`${storageKey}:${group.id}`, false);

  return (
    <section className={`${styles.stack} ${group.urgent ? styles.urgent : ""}`}>
      <button type="button" className={styles.head} onClick={() => setShut(!shut)} aria-expanded={!shut}>
        <span className={styles.headLeft}>
          <span className={`${styles.chevron} ${shut ? styles.chevronShut : ""}`}>
            <FiChevronDown size={15} />
          </span>
          {group.icon && <span className={styles.glyph}>{group.icon}</span>}
          {group.label !== group.icon && <span className={styles.title}>{group.label}</span>}
          <span className={styles.count}>{group.goals.length}</span>
        </span>

        {/* What the whole stack still needs, which is the figure a heading is
            worth having: six goals due this quarter is a number of items, and
            €4,200 between them is a decision. */}
        {group.remaining > 0 && (
          <span className={styles.headTotals}>
            {t("goals.stackLeft", { amount: actions.formatCurrency(group.remaining) })}
            {group.monthlyNeeded > 0 && <> · <strong>{t("goals.stackNeedPerMonth", { amount: actions.formatCurrency(group.monthlyNeeded) })}</strong></>}
          </span>
        )}
      </button>

      {!shut && (
        <div className={styles.rows}>
          {group.goals.map((goal) => (
            <GoalRow key={goal.id} goal={goal} {...actions} onPickWhy={group.unanswered ? actions.onPickWhy : undefined} />
          ))}
        </div>
      )}
    </section>
  );
}

export function GoalStacks({ groups, storageKey, ...actions }: { groups: GoalGroup[]; storageKey: string } & RowActions) {
  // The rest element is a fresh object on every render, and it is both passed
  // down and spread onto every row — so every row saw new props whatever the
  // page did about its handlers. Holding it steady is what makes the work the
  // page has done upstream reach the rows at all.
  const { formatCurrency, onViewHistory, onAddDeposit, onWithdraw, onDelete, onEdit, onTogglePause, onEnd, onExpense, onReopen, onPickWhy, flashed } = actions;
  const steady = useMemo<RowActions>(
    () => ({ formatCurrency, onViewHistory, onAddDeposit, onWithdraw, onDelete, onEdit, onTogglePause, onEnd, onExpense, onReopen, onPickWhy, flashed }),
    [formatCurrency, onViewHistory, onAddDeposit, onWithdraw, onDelete, onEdit, onTogglePause, onEnd, onExpense, onReopen, onPickWhy, flashed],
  );

  return (
    <div className={styles.stacks}>
      {groups.map((group) => (
        <Stack key={group.id} group={group} actions={steady} storageKey={storageKey} />
      ))}
    </div>
  );
}
