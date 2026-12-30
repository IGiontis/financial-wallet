import { useMemo } from "react";
import { Modal, ModalBody, ModalHeader } from "reactstrap";
import { ActionButton } from "../../../shared/buttons";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { FiCalendar, FiCheck, FiCreditCard, FiEdit2, FiPauseCircle, FiRepeat, FiRotateCcw } from "react-icons/fi";
import type { IconType } from "react-icons";
import { parseISOMonth } from "../../../shared/utils/dates";
import { incomeHistory, incomeRows, isSettled, type ExpectedAmount, type HistoryChip, type Income, type IncomeStatus, type ArrivalUndo } from "../incomesUtils";
import { useIncomeIcon } from "./incomeIconContext";
import { incomeEndText, incomeStartText, scheduleText, statusTag, type IncomeFormats } from "../incomeText";
import styles from "../css/IncomesPage.module.css";
import { ActionList, ActionRow } from "../../../shared/components/ActionList";
import { ActionsButton } from "../../../shared/components/ActionsButton";
import { SteadyScreens } from "../../../shared/components/SteadyScreens";
import { ViewBack } from "../../../shared/components/ViewBack";
import { useWindowViews } from "../../../shared/hooks/useWindowViews";
import { DeleteButton } from "../../../shared/components/DeleteButton";
import { DialogFooter } from "../../../shared/components/DialogFooter";
import { RollingFigure } from "../../../shared/motion/RollingFigure";

// What an income is, to read: nothing in the body is a control. Changing it is «Επεξεργασία», and what is said about one
// time lives on the row's ⋮ («Αυτή τη φορά…»). With a time to mark, «Ήρθε» has the foot to itself.

export interface IncomeCardProps {
  income: Income;
  statuses: IncomeStatus[];
  expected: ExpectedAmount;
  /** Every time that came, newest first — see `undoableArrivals`. */
  arrivals: ArrivalUndo[];
  /** Asks first. Left out where nothing is undone from here. */
  onUndoArrival?: (income: Income, arrival: ArrivalUndo) => void;
  accountName?: string;
  formatCurrency: (n: number) => string;
  f: IncomeFormats;
  now: Date;
  onClose: () => void;
  /** Left out where the income is not changed from here — no button then. */
  onEdit?: (income: Income) => void;
  /** The edit button's words, where it leads elsewhere («Αλλαγή στα Έσοδα»). */
  editLabel?: string;
  onArrive: (income: Income, status: IncomeStatus) => void;
  onRestore?: (income: Income) => void;
  /** Asks first. Left out where nothing is deleted from here. */
  onDelete?: (income: Income) => void;
  /** The view it opens on: something pressed there was cancelled. */
  opensOn?: IncomeWindowView;
}

function pauseText(income: Income, t: TFunction, f: IncomeFormats): string | undefined {
  const pause = income.pause;
  if (!pause) return undefined;
  const from = parseISOMonth(pause.from);
  const to = pause.to ? parseISOMonth(pause.to) : null;
  if (!from) return undefined;
  if (pause.yearly && pause.months) return t("incomes.card.pauseYearlyMonths", { months: pause.months.map((m) => f.monthShort.format(new Date(2026, m, 1))).join(", ") });
  if (!to) return t("incomes.card.stopsFrom", { month: f.monthYearShort.format(from) });
  if (pause.yearly) return t("incomes.card.pauseYearly", { from: f.monthShort.format(from), to: f.monthShort.format(to) });
  return t("incomes.card.pauseOnce", { from: f.monthYearShort.format(from), to: f.monthYearShort.format(to) });
}

type ChipTone = "arrived" | "late" | "ask" | "missed" | "skipped" | "paused" | "coming" | "none";

/** One month (or time) of the history: its colour, and the word or figure on it. */
function chipLook(chip: HistoryChip, income: Income, t: TFunction, compact: Intl.NumberFormat): { tone: ChipTone; value: string } {
  const status = chip.status;
  if (status && isSettled(status) && status.arrival) {
    return { tone: "arrived", value: income.variable ? compact.format(status.arrival.amount) : String(status.arrival.date.getDate()) };
  }
  switch (chip.state) {
    case "late":
      return { tone: "late", value: t("incomes.card.chipLate") };
    case "ask":
      return { tone: "ask", value: "?" };
    case "missed":
      return { tone: "missed", value: t("incomes.card.chipMissed") };
    case "skipped":
      return { tone: "skipped", value: t("incomes.card.chipSkipped") };
    case "paused":
      return { tone: "paused", value: t("incomes.card.chipPaused") };
    case "due":
    case "upcoming":
      return { tone: "coming", value: status ? String(status.expectedDate.getDate()) : "…" };
    default:
      return { tone: "none", value: "" };
  }
}

const CHIP_CLASS: Record<ChipTone, string> = {
  arrived: styles.chipArrived,
  late: styles.chipLate,
  ask: styles.chipAsk,
  missed: styles.chipMissed,
  skipped: styles.chipSkipped,
  paused: styles.chipPaused,
  coming: styles.chipComing,
  none: styles.chipNone,
};

function Fact({ icon: Icon, label, value, sub }: { icon: IconType; label: string; value: string; sub?: string }) {
  return (
    <div className={styles.readRow}>
      <span className={styles.readIcon} aria-hidden>
        <Icon />
      </span>
      <span className={styles.readLabel}>{label}</span>
      <span className={styles.readValue}>
        {value}
        {sub && <span className={styles.readSub}>{sub}</span>}
      </span>
    </div>
  );
}

/** One «Ήρθε»: the day it came, the month it was for. */
function Arrival({ arrival, f }: { arrival: ArrivalUndo; f: IncomeFormats }) {
  const { t } = useTranslation();
  return (
    <span>
      <span className="d-block">{f.weekdayDate.format(arrival.date)}</span>
      <span className={styles.readSub}>
        {t("incomes.card.recordFor", { month: f.monthYearShort.format(arrival.due) })}
        {/* Said «ήρθε» with nothing written: the bank already had it. */}
        {arrival.transactionIds.length === 0 && ` · ${t("incomes.card.noRecord")}`}
      </span>
    </span>
  );
}

/** The «Ήρθε» listed, the newest first. */
const RECORDS_SHOWN = 6;
const arrivalKey = (arrival: ArrivalUndo) => `${arrival.due.getTime()}:${arrival.transactionIds.join(",")}`;

/** To read, what can be done, and which «Ήρθε» to take back: each one press further in. */
const VIEWS = ["card", "actions", "arrivals"] as const;
export type IncomeWindowView = (typeof VIEWS)[number];

export default function IncomeCard({ income, statuses, expected, arrivals, accountName, formatCurrency, f, now, onClose, onEdit, editLabel, onArrive, onRestore, onDelete, onUndoArrival, opensOn }: IncomeCardProps) {
  const { t } = useTranslation();
  const iconOf = useIncomeIcon();
  const mine = useMemo(() => statuses.filter((s) => s.incomeId === income.id), [statuses, income.id]);
  const chips = useMemo(() => incomeHistory(income, mine, now), [income, mine, now]);
  const row = useMemo(() => incomeRows([income], mine, now)[0], [income, mine, now]);
  const compact = useMemo(() => new Intl.NumberFormat(f.lang, { maximumFractionDigits: 0 }), [f.lang]);
  const archived = income.active === false;

  const focus = row?.focus;
  // The time «Ήρθε» records: this one while it is open, else the next one, always there, so a salary paid early can be marked
  // the day it lands.
  const open = archived ? undefined : focus && !isSettled(focus) && focus.state !== "skipped" ? focus : row?.next && !isSettled(row.next) ? row.next : undefined;
  const upcoming = focus && !isSettled(focus) && focus.state !== "skipped" && focus.state !== "missed" ? focus : row?.next;
  // Not running yet: the header says when it starts, not «σε 119 μέρες» as if it were the next of many.
  const starts = archived ? undefined : incomeStartText(income, now, t, f);
  const ends = archived ? undefined : incomeEndText(income, now, t, f);
  const tag = starts ? { text: starts, tone: "start" } : focus ? statusTag(focus, t, f) : undefined;

  const amount = income.variable ? `≈ ${formatCurrency(expected.amount)}` : formatCurrency(income.amount);
  const amountSub = income.variable
    ? expected.estimated
      ? t("incomes.card.estimate", { count: expected.recent.length })
      : t("incomes.card.mean", { amount: formatCurrency(expected.amount), list: expected.recent.map((n) => formatCurrency(n)).join(" + ") })
    : t("incomes.card.fixed");
  const pause = pauseText(income, t, f);
  const { view, depth, turnTo, back, toActions } = useWindowViews(VIEWS, opensOn);
  const undoes = !!onUndoArrival && arrivals.length > 0;
  const edits = !!onEdit && !archived;

  const tones = new Set(chips.map((chip) => chipLook(chip, income, t, compact).tone));
  const legend = (["arrived", "late", "missed", "coming"] as const).filter((tone) => tones.has(tone));

  return (
    <Modal isOpen toggle={onClose} centered scrollable>
      <SteadyScreens step={view} depth={depth} />
      {view !== "card" && (
        <ModalHeader toggle={onClose}>
          <ViewBack {...back} />
          {t(view === "arrivals" ? "incomes.actions.undoArrival" : "common.actions")}
        </ModalHeader>
      )}
      {view === "actions" && (
        <ModalBody key="actions">
          {/* Whose they are: the title names the view. */}
          <p className="text-body-secondary mb-2">{income.name}</p>
          <ActionList>
            {undoes && <ActionRow icon={<FiRotateCcw />} label={t("incomes.actions.undoArrival")} line={t("incomes.card.undoLine")} onClick={() => turnTo("arrivals")} />}
            {edits && <ActionRow icon={<FiEdit2 />} label={editLabel ?? t("common.edit")} line={t("incomes.card.editLine")} onClick={() => onEdit(income)} />}
            {onDelete && <DeleteButton row opensConfirm onClick={() => onDelete(income)} />}
          </ActionList>
        </ModalBody>
      )}
      {view === "arrivals" && onUndoArrival && (
        <ModalBody key="arrivals">
          <p className="text-body-secondary mb-2">{income.name}</p>
          <div className={styles.readCard}>
            {arrivals.slice(0, RECORDS_SHOWN).map((arrival) => (
              <button
                key={arrivalKey(arrival)}
                type="button"
                className={`${styles.recordRow} ${styles.recordButton}`}
                onClick={() => onUndoArrival(income, arrival)}
                aria-label={t("incomes.card.undoOne", { date: f.weekdayDate.format(arrival.date) })}
              >
                <Arrival arrival={arrival} f={f} />
                <span className="d-flex align-items-center gap-2">
                  <span className={`${styles.factAmount} ${styles.amountArrived}`}><RollingFigure>{formatCurrency(arrival.amount)}</RollingFigure></span>
                  <FiRotateCcw size={15} className="text-body-secondary" aria-hidden />
                </span>
              </button>
            ))}
          </div>
        </ModalBody>
      )}
      {view === "card" && (
      <>
      <ModalHeader toggle={onClose} tag="div" className="w-100">
        <div className="d-flex align-items-center gap-2 flex-wrap">
          <span aria-hidden>{iconOf(income)}</span>
          <span className="fw-semibold h6 mb-0">{income.name}</span>
          {income.isSalary && <span className={`${styles.pill} ${styles.pill_muted}`}>{t("incomes.card.mySalary")}</span>}
        </div>
        {tag && !archived && <span className={`${styles.pill} ${styles[`pill_${tag.tone}`]} mt-1 d-inline-block`}>{tag.text}</span>}
      </ModalHeader>

      <ModalBody>
        {archived && (
          <p className="text-body-secondary mb-3" style={{ fontSize: "var(--fs-text)" }}>
            {t("incomes.card.archived")}
          </p>
        )}

        {income.day === undefined && income.frequency !== "weekly" && !archived && (
          <p className="mb-3" style={{ fontSize: "var(--fs-text)", color: "var(--color-goal-text)" }}>
            {t("incomes.card.undated")}
          </p>
        )}

        <div className={styles.readCard}>
          <Fact icon={FiRepeat} label={t("incomes.card.howOften")} value={scheduleText(income, t, f)} />
          <Fact icon={FiCheck} label={t("incomes.card.howMuch")} value={amount} sub={amountSub} />
          <Fact icon={FiCreditCard} label={t("incomes.card.where")} value={accountName ?? t("incomes.card.noAccount")} />
          {upcoming && !archived && (
            <Fact
              icon={FiCalendar}
              // A late one is not "next": it is the one still owed.
              label={upcoming.state === "late" || upcoming.state === "ask" ? t("incomes.card.wasDue") : t("incomes.card.nextTime")}
              value={f.weekdayDate.format(upcoming.expectedDate)}
              sub={statusTag(upcoming, t, f).text}
            />
          )}
          {pause && <Fact icon={FiPauseCircle} label={t("incomes.card.pause")} value={pause} />}
          {ends && <Fact icon={FiPauseCircle} label={t("incomes.card.lastTime")} value={ends} />}
        </div>

        <div className="fw-semibold mt-3 mb-2" style={{ fontSize: "var(--fs-text)" }}>
          {income.variable ? t("incomes.card.historyAmounts") : income.frequency === "monthly" ? t("incomes.card.historyDays") : t("incomes.card.historyTimes")}
        </div>
        <div className={styles.strip}>
          {chips.map((chip) => {
            const look = chipLook(chip, income, t, compact);
            const label = income.frequency === "monthly" ? f.monthShort.format(chip.date) : f.dayMonthShort.format(chip.date);
            return (
              <div key={chip.key} className={`${styles.chip} ${CHIP_CLASS[look.tone]}`} title={chip.status ? statusTag(chip.status, t, f).text : look.value}>
                <span className={styles.chipLabel}>{label}</span>
                <span className={styles.chipValue}>{look.value}</span>
              </div>
            );
          })}
        </div>
        {legend.length > 0 && (
          <div className={styles.chipLegend} aria-hidden>
            {legend.map((tone) => (
              <span key={tone}>
                <span className={`${styles.chipSwatch} ${CHIP_CLASS[tone]}`} />
                {t(`incomes.card.legend.${tone}`)}
              </span>
            ))}
          </div>
        )}

        {arrivals.length > 0 && (
          <div className="mt-3">
            <div className="fw-semibold mb-1" style={{ fontSize: "var(--fs-text)" }}>
              {t("incomes.card.records")}
            </div>
            <div className={styles.readCard}>
              {arrivals.slice(0, RECORDS_SHOWN).map((arrival) => (
                <div key={arrivalKey(arrival)} className={styles.recordRow}>
                  <Arrival arrival={arrival} f={f} />
                  <span className={`${styles.factAmount} ${styles.amountArrived}`}><RollingFigure>{formatCurrency(arrival.amount)}</RollingFigure></span>
                </div>
              ))}
            </div>
          </div>
        )}
      </ModalBody>

      <DialogFooter main>
        {(undoes || edits || onDelete) && <ActionsButton {...toActions} />}
        {archived
          ? onRestore && (
              <ActionButton intent="confirm" onClick={() => onRestore(income)}>
                <FiRotateCcw className="me-1" aria-hidden />
                {t("incomes.card.restore")}
              </ActionButton>
            )
          : open && (
              <ActionButton intent="confirm" onClick={() => onArrive(income, open)}>
                <FiCheck className="me-1" aria-hidden />
                {t("incomes.arrive")}
              </ActionButton>
            )}
      </DialogFooter>
      </>
      )}
    </Modal>
  );
}
