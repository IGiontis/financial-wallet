import { addDays, parseISO } from "date-fns";
import type { TFunction } from "i18next";
import { dateFormat } from "../../shared/utils/dates";
import type { Bill, BillFrequency, BillPayment } from "../../shared/types/IndexTypes";
import { getIntervalCount, getPeriodKey, shiftPeriodStart } from "./billsUtils";

// A bill's periods in words: one («Σεπτέμβριος 2026», «2027», «Εβδομάδα 14 Σεπ»), many («Ιαν 2027 – Δεκ 2027,
// Μαρ 2028»), and how many («12 μήνες»).

/** The first and last day of a period. */
export interface PeriodSpan {
  start: Date;
  end: Date;
}

type Cadence = Pick<Bill, "frequency" | "intervalCount" | "anchorDate" | "createdAt">;

const frequencyOfKey = (key: string): BillFrequency => (key.includes("W") ? "weekly" : key.includes("-") ? "monthly" : "yearly");

/** The days a stored `periodKey` covers — read by the bill as it is now, or by the key alone when its frequency has changed since. */
export function spanOfKey(bill: Cadence, key: string): PeriodSpan {
  const start = parseISO(key);
  const frequency = frequencyOfKey(key);
  const same = frequency === bill.frequency && getPeriodKey(bill, start) === key;
  return { start, end: addDays(shiftPeriodStart(same ? bill : { frequency }, start, 1), -1) };
}

/** One period in full; a range when it spans several months or years, as a bill every two of them does. */
export function periodLabel(frequency: BillFrequency, { start, end }: PeriodSpan, t: TFunction, lang: string): string {
  if (frequency === "yearly") return start.getFullYear() === end.getFullYear() ? `${start.getFullYear()}` : `${start.getFullYear()}–${end.getFullYear()}`;
  if (frequency === "weekly") return t("bills.weekOf", { date: dateFormat("dayShort", lang).format(start) });

  const month = dateFormat("monthYear", lang);
  const sameMonth = start.getMonth() === end.getMonth() && start.getFullYear() === end.getFullYear();
  return sameMonth ? month.format(start) : `${dateFormat("monthShort", lang).format(start)} – ${month.format(end)}`;
}

/** Many periods: the ones side by side as one range, the scattered ones each on its own. A single one is said in full. */
export function periodsLabel(frequency: BillFrequency, spans: PeriodSpan[], t: TFunction, lang: string): string {
  if (spans.length === 1) return periodLabel(frequency, spans[0], t, lang);
  const runs: PeriodSpan[] = [];
  for (const span of [...spans].sort((a, b) => a.start.getTime() - b.start.getTime())) {
    const last = runs[runs.length - 1];
    if (last && addDays(last.end, 1).getTime() === span.start.getTime()) last.end = span.end;
    else runs.push({ ...span });
  }
  const text = dateFormat(frequency === "weekly" ? "day" : "monthYearShort", lang);
  return runs
    .map(({ start, end }) => {
      if (frequency === "yearly") return periodLabel(frequency, { start, end }, t, lang);
      const [from, to] = [text.format(start), text.format(end)];
      return from === to ? from : `${from} – ${to}`;
    })
    .join(", ");
}

/** The last day paid for, as the bill counts: «Δεκ 2027», «2028», or the day for a weekly one. */
export function paidThroughLabel(frequency: BillFrequency, day: Date, lang: string): string {
  return frequency === "yearly" ? `${day.getFullYear()}` : dateFormat(frequency === "weekly" ? "day" : "monthYearShort", lang).format(day);
}

/** Every period a payment settled, oldest first: its own, and those of the rows it covers. */
export const settledSpans = (bill: Cadence, payment: BillPayment, payments: BillPayment[]): PeriodSpan[] =>
  [payment, ...payments.filter((p) => p.coveredBy === payment.id)]
    .map((p) => p.periodKey)
    .sort()
    .map((key) => spanOfKey(bill, key));

/** The last day already paid for past today, runs and lone periods alike; undefined when nothing ahead is paid. */
export function lastPaidAhead(bill: Cadence, payments: Pick<BillPayment, "periodKey">[], now: Date = new Date()): Date | undefined {
  const last = payments.map((p) => spanOfKey(bill, p.periodKey)).reduce<PeriodSpan | undefined>((far, span) => (span.start > now && (!far || span.end > far.end) ? span : far), undefined);
  return last?.end;
}

const unitOf = (bill: Pick<Bill, "frequency" | "intervalCount">) => (getIntervalCount(bill) > 1 ? "periods" : bill.frequency);

/** «12 μήνες», «3 χρόνια» — «6 περίοδοι» for a bill every two months, whose period is no month. */
export const periodCount = (bill: Pick<Bill, "frequency" | "intervalCount">, count: number, t: TFunction): string => t(`bills.ahead.count_${unitOf(bill)}`, { count });

/** The same inside a phrase: «για 12 μήνες». */
export const forPeriods = (bill: Pick<Bill, "frequency" | "intervalCount">, count: number, t: TFunction): string => t(`bills.ahead.for_${unitOf(bill)}`, { count });
