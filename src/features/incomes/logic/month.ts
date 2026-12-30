import { startOfDay, startOfMonth, subMonths } from "date-fns";
import { toISOMonth } from "../../../shared/utils/dates";
import { isPausedOn } from "../../bills/billsUtils";
import { round2 } from "../../../shared/utils/rounding";
import { type IncomeStatus, isSettled, needsYou, type IncomeState } from "./arrived";
import { type Income, isActiveIncome } from "./shape";
import { incomeStart } from "./occurrences";

export type SegmentState = "arrived" | "missing" | "ask";

/** One piece of the month's bar: one income, in one state. */
export interface MonthSegment {
  incomeId: string;
  amount: number;
  state: SegmentState;
  approximate: boolean;
}

export interface MonthSummary {
  month: string;
  /** Everything for the month except what is not coming this time, in date order. */
  items: IncomeStatus[];
  /** What came — the real amounts, not the expected ones. */
  arrived: number;
  /** Still to come, late, or never written down: the expected figures. */
  missing: number;
  /** Waiting for the bank question: counted nowhere until answered. */
  asking: number;
  /** arrived + missing + asking. */
  total: number;
  arrivedCount: number;
  count: number;
  /** Something still owed is an estimate, so the totals wear a «≈». */
  approximate: boolean;
  segments: MonthSegment[];
}

/**
 * The month the bar answers about. Arrivals count in the month they are for (October's salary paid on 28 September is
 * October's), at the amount that came; what has not come, at what it is expected to bring. So the parts always add up to
 * the total.
 */
export function monthSummary(statuses: IncomeStatus[], month: string): MonthSummary {
  const items = statuses.filter((s) => s.forMonth === month && s.state !== "skipped").sort((a, b) => a.date.getTime() - b.date.getTime());
  let arrived = 0;
  let missing = 0;
  let asking = 0;
  let arrivedCount = 0;
  let approximate = false;
  const segments: MonthSegment[] = [];

  const add = (incomeId: string, amount: number, state: SegmentState, approx: boolean) => {
    const same = segments.find((s) => s.incomeId === incomeId && s.state === state);
    if (same) {
      same.amount = round2(same.amount + amount);
      same.approximate ||= approx;
    } else segments.push({ incomeId, amount: round2(amount), state, approximate: approx });
  };

  for (const item of items) {
    if (isSettled(item) && item.arrival) {
      arrived += item.arrival.amount;
      arrivedCount += 1;
      add(item.incomeId, item.arrival.amount, "arrived", false);
    } else if (item.state === "ask") {
      asking += item.expected;
      approximate ||= item.approximate;
      add(item.incomeId, item.expected, "ask", item.approximate);
    } else {
      missing += item.expected;
      approximate ||= item.approximate;
      add(item.incomeId, item.expected, "missing", item.approximate);
    }
  }

  // Arrived first, so the bar fills from the left the way it is read.
  const rank: Record<SegmentState, number> = { arrived: 0, ask: 1, missing: 2 };
  segments.sort((a, b) => rank[a.state] - rank[b.state]);

  return {
    month,
    items,
    arrived: round2(arrived),
    missing: round2(missing),
    asking: round2(asking),
    total: round2(arrived + missing + asking),
    arrivedCount,
    count: items.length,
    approximate,
    segments,
  };
}

export type RowSection = "waiting" | "arrived" | "later";

/** One income's line on the list, filed under the section it belongs to now. */
export interface IncomeRow {
  income: Income;
  section: RowSection;
  /** The time the row is about: the oldest still open, or this month's last arrival. */
  focus?: IncomeStatus;
  /** Every open time behind "waiting" (late, asked about, or due this month). */
  open: IncomeStatus[];
  /** This month's arrivals behind "arrived". */
  settled: IncomeStatus[];
  /** The time after the focus — «επόμενος Παρ. 30/10». */
  next?: IncomeStatus;
}

/**
 * The list: «Περιμένεις» for what is open, «Ήρθαν» for what came this month, and the rest underneath. Open means late or
 * asked about, whichever month it was for, or still to come this month; next month's stays with this month's arrival as
 * «επόμενο …».
 */
export function incomeRows(incomes: Income[], statuses: IncomeStatus[], now: Date): IncomeRow[] {
  const today = startOfDay(now);
  const month = toISOMonth(today);
  return incomes.filter(isActiveIncome).map((income) => {
    const mine = statuses.filter((s) => s.incomeId === income.id);
    const open = mine.filter((s) => needsYou(s) || ((s.state === "due" || s.state === "upcoming") && s.forMonth <= month));
    const settled = mine.filter((s) => s.forMonth === month && isSettled(s));
    const section: RowSection = open.length > 0 ? "waiting" : settled.length > 0 ? "arrived" : "later";
    const focus = section === "waiting" ? open[0] : section === "arrived" ? settled[settled.length - 1] : (mine.find((s) => s.forMonth === month) ?? mine.find((s) => s.date > today));
    const next = focus ? mine.find((s) => s.date > focus.date && s.date > today && !isSettled(s)) : undefined;
    return { income, section, focus, open, settled, next };
  });
}

export interface HistoryChip {
  key: string;
  /** The month (monthly) or the day (weekly, yearly) the chip stands for. */
  date: Date;
  /** "paused": a month the income is off. "none": nothing expected then. */
  state: IncomeState | "paused" | "none";
  status?: IncomeStatus;
}

/**
 * When it came over the last 6 months, or, for a variable income, how much. A monthly income gets one chip per calendar
 * month, so a pause shows as a gap; weekly and yearly ones do not fit six months, so they get their last six times.
 */
export function incomeHistory(income: Income, statuses: IncomeStatus[], now: Date, count = 6): HistoryChip[] {
  const today = startOfDay(now);
  const mine = statuses.filter((s) => s.incomeId === income.id);

  if (income.frequency === "monthly") {
    return Array.from({ length: count }, (_, i) => {
      const monthDate = startOfMonth(subMonths(today, count - 1 - i));
      const key = toISOMonth(monthDate);
      const status = mine.find((s) => s.forMonth === key);
      if (status) return { key, date: monthDate, state: status.state, status };
      const first = incomeStart(income);
      const paused = !!first && monthDate >= startOfMonth(first) && isPausedOn({ pause: income.pause }, monthDate);
      return { key, date: monthDate, state: paused ? "paused" : "none" };
    });
  }

  return mine
    .filter((s) => s.date <= today || isSettled(s))
    .slice(-count)
    .map((status) => ({ key: status.key, date: status.date, state: status.state, status }));
}
