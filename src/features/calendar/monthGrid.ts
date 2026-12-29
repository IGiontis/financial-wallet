import { dateFormat } from "../../shared/utils/dates";

/** The squares of a month, Monday first, in whole weeks: the days outside it are there to be left empty. */
export function monthCells(month: Date): Date[] {
  const lead = (month.getDay() + 6) % 7;
  const length = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const total = Math.ceil((lead + length) / 7) * 7;
  return Array.from({ length: total }, (_, i) => new Date(month.getFullYear(), month.getMonth(), i - lead + 1));
}

/** The week's letters, Monday first. */
export const weekdayLetters = (lang: string): string[] => Array.from({ length: 7 }, (_, i) => dateFormat("weekdayNarrow", lang).format(new Date(2024, 0, 1 + i)));

/** Below a tablet: the day's list sits under the month instead of in a dialog. */
export const DAY_LIST_QUERY = "(max-width: 767.98px)";
