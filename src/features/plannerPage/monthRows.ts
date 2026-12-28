import type { PlanPeriod } from "./plannerUtils";

export interface MonthRow {
  key: string;
  /** The month — or a quarter, from eighteen months up — named in full. */
  name: string;
  quarter: boolean;
  /** First and last day. */
  start: Date;
  end: Date;
  from: number;
  income: number;
  outgoing: number;
  to: number;
}

/** The periods as rows that start where the one before ended: each row's `from` + in − out is its `to`. Exported for the test. */
export function monthRows(periods: PlanPeriod[], opening: number, name: (period: PlanPeriod) => string): MonthRow[] {
  let from = opening;
  return periods.map((period) => {
    const quarter = period.key.includes("Q");
    const end = new Date(period.start.getFullYear(), period.start.getMonth() + (quarter ? 3 : 1), 0);
    const row = { key: period.key, name: name(period), quarter, start: period.start, end, from, income: period.income, outgoing: period.outgoing, to: period.balance };
    from = period.balance;
    return row;
  });
}
