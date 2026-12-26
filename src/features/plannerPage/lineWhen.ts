import type { TFunction } from "i18next";
import { dateFormat } from "../../shared/utils/dates";
import { monthStart, type BudgetLine } from "./plannerUtils";

/** When a planner line runs, in words («Δεκ — Απρ · κάθε χρόνο», «από Φεβ 2027»), or undefined for a plain every-month line. */
export function lineWhenLabel(line: BudgetLine | undefined, t: TFunction, lang: string): string | undefined {
  if (!line?.from && !line?.to) return undefined;
  const short = dateFormat("monthShort", lang);
  const withYear = dateFormat("monthYearShort", lang);
  const stop = monthStart(line.until);
  const until = (text: string) => (stop ? `${text} ${t("planner.seasonToOnly", { month: withYear.format(stop) })}` : text);
  // Months picked one by one: named, in the year's order.
  if (line.yearly && line.months?.length) return until(`${line.months.map((m) => short.format(new Date(2026, m, 1))).join(", ")} · ${t("planner.seasonYearlyTag")}`);
  const name = (key: string | undefined) => (monthStart(key) ? short.format(monthStart(key)!) : undefined);
  const from = name(line.from);
  const to = name(line.to);
  // A season of one month reads as that month: a yearly one with no closing month is not "from August on", nor "Aug — Aug".
  const span = from && to ? (line.from === line.to ? (line.yearly ? from : withYear.format(monthStart(line.from)!)) : `${from} — ${to}`) : from ? (line.yearly ? from : t("planner.seasonFromOnly", { month: withYear.format(monthStart(line.from)!) })) : t("planner.seasonToOnly", { month: withYear.format(monthStart(line.to)!) });
  if (!line.yearly) return span;

  return until(`${span} · ${t("planner.seasonYearlyTag")}`);
}
