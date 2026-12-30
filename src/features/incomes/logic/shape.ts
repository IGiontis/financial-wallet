import { addDays } from "date-fns";
import type { BillPause, Category } from "../../../shared/types/IndexTypes";
import { parseISODay, parseISOMonth } from "../../../shared/utils/dates";
import { round2 } from "../../../shared/utils/rounding";

// The regular money in, the mirror of the Bills page. «Ήρθε» writes an ordinary income transaction carrying `incomeId` and
// `incomeDue`: the transaction is the receipt, so deleting it takes the «Ήρθε» back. The list sits on the user document
// (`workspace.incomes`): no extra read, no collection. «Has it come?» is decided in `arrived` alone.

/** Where the list lives on the user document — see `useWorkspaceSetting`. */
export const INCOMES_KEY = "incomes";
/** The salary suggestions answered «Όχι», so the same one is not offered again. */
export const DECLINED_SALARY_KEY = "incomes-declined-salary";

export const INCOME_KINDS = ["salary", "rent", "allowance", "pension", "work", "other"] as const;
export type IncomeKind = (typeof INCOME_KINDS)[number];

export const INCOME_FREQUENCIES = ["weekly", "monthly", "yearly"] as const;
export type IncomeFrequency = (typeof INCOME_FREQUENCIES)[number];

/** The kind gives the icon, and the category suggested for its records. */
export const KIND_ICON: Record<IncomeKind, string> = {
  salary: "💼",
  rent: "🏠",
  allowance: "🏛️",
  pension: "🧓",
  work: "🎓",
  other: "💰",
};

export interface Income {
  id: string;
  /** As the user says it: «Ιδιαίτερα μαθήματα». */
  name: string;
  kind: IncomeKind;
  /**
   * In base currency. For a variable income the estimate the plan uses until three arrivals exist; then the mean of the last
   * three wins.
   */
  amount: number;
  /** The figure differs every time, so «Ήρθε» asks for it. */
  variable?: boolean;
  frequency: IncomeFrequency;
  /** Every N weeks / months / years, counted from `start`. 1 when absent. */
  every?: number;
  /**
   * Monthly and yearly: the day of the month, 1–31, where a day the month does not have means its last. Weekly: the weekday,
   * 0 = Sunday. Absent only on what was carried over from the Planner's budget lines (`IncomeOccurrence.undated`).
   */
  day?: number;
  /** Yearly only: the month, 0–11. */
  month?: number;
  /** Monthly and yearly: a day that falls on a weekend is expected the Friday before. Absent: on the day itself. */
  fridayBefore?: boolean;
  /**
   * The first time, "YYYY-MM" (or "YYYY-MM-DD" for a weekly one, which counts its weeks from a day). "Every N" is counted
   * from here.
   */
  start: string;
  /** The last month it comes, "YYYY-MM", inclusive. Absent: it does not stop. */
  end?: string;
  /** The same shape as a bill's pause: months when it does not come. */
  pause?: BillPause;
  /** The Banks & cash account the money lands in, when the user said. */
  accountId?: string;
  /** The income category its records are written under. */
  categoryId?: string;
  /** «Αυτό είναι ο μισθός μου» — at most one income has it. */
  isSalary?: boolean;
  /** `false` archives it without losing its history. Absent means active. */
  active?: boolean;
}

export const MAX_EVERY = 24;

/** Every N periods, kept to something sane whatever was stored. */
export const everyOf = (income: Pick<Income, "every">) => {
  const n = Math.round(Number(income.every ?? 1));
  return Number.isFinite(n) ? Math.min(Math.max(n, 1), MAX_EVERY) : 1;
};

export const isActiveIncome = (income: Pick<Income, "active">) => income.active !== false;

/** Firestore refuses `undefined` anywhere in a document, nested objects included. */
export const withoutUndefined = <T extends object>(value: T): T => Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as T;

const isMonthKey = (value: unknown): value is string => typeof value === "string" && !!parseISOMonth(value);
const isStartKey = (value: unknown): value is string => typeof value === "string" && (!!parseISOMonth(value) || !!parseISODay(value));

function cleanPause(raw: unknown): BillPause | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const { from, to, yearly, months } = raw as BillPause;
  if (!isMonthKey(from)) return undefined;
  if (to !== undefined && !isMonthKey(to)) return undefined;
  // Months picked one by one: whole calendar months, each once, in order.
  const picked = yearly && Array.isArray(months) ? [...new Set(months.filter((m) => Number.isInteger(m) && m >= 0 && m <= 11))].sort((a, b) => a - b) : [];
  if (picked.length > 0) return { from, yearly: true, months: picked };
  return withoutUndefined({ from, to, yearly: yearly && to ? true : undefined });
}

const intIn = (value: unknown, min: number, max: number): number | undefined => {
  const n = typeof value === "number" ? value : typeof value === "string" && value.trim() !== "" ? Number(value) : NaN;
  return Number.isInteger(n) && n >= min && n <= max ? n : undefined;
};

/**
 * One stored income, checked before it is trusted, or undefined when it is beyond use: one malformed entry must cost that
 * entry, not the page. Odd fields are repaired; only what the dates cannot be worked out without (the id, the amount, how
 * often, when it began) throws the entry away.
 */
export function cleanIncome(raw: unknown): Income | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== "string" || !r.id || typeof r.name !== "string") return undefined;

  const amount = typeof r.amount === "number" ? r.amount : Number(r.amount);
  if (!Number.isFinite(amount) || amount < 0) return undefined;
  if (!INCOME_FREQUENCIES.includes(r.frequency as IncomeFrequency)) return undefined;
  if (!isStartKey(r.start)) return undefined;

  const frequency = r.frequency as IncomeFrequency;
  return withoutUndefined<Income>({
    id: r.id,
    name: r.name,
    kind: INCOME_KINDS.includes(r.kind as IncomeKind) ? (r.kind as IncomeKind) : "other",
    amount: round2(amount),
    variable: r.variable === true ? true : undefined,
    frequency,
    every: everyOf({ every: r.every as number }) > 1 ? everyOf({ every: r.every as number }) : undefined,
    day: frequency === "weekly" ? intIn(r.day, 0, 6) : intIn(r.day, 1, 31),
    month: frequency === "yearly" ? intIn(r.month, 0, 11) : undefined,
    fridayBefore: r.fridayBefore === true && frequency !== "weekly" ? true : undefined,
    start: r.start,
    end: isMonthKey(r.end) ? r.end : undefined,
    pause: cleanPause(r.pause),
    accountId: typeof r.accountId === "string" && r.accountId ? r.accountId : undefined,
    categoryId: typeof r.categoryId === "string" && r.categoryId ? r.categoryId : undefined,
    isSalary: r.isSalary === true ? true : undefined,
    active: r.active === false ? false : undefined,
  });
}

/** The stored list, each entry checked. Duplicate ids keep the first. */
export function cleanIncomes(stored: unknown): Income[] {
  if (!Array.isArray(stored)) return [];
  const seen = new Set<string>();
  const result: Income[] = [];
  for (const raw of stored) {
    const income = cleanIncome(raw);
    if (!income || seen.has(income.id)) continue;
    seen.add(income.id);
    result.push(income);
  }
  return result;
}

/**
 * The list with one income added or replaced. «Αυτό είναι ο μισθός μου» belongs to one income only (the Overview counts "to
 * pay day" from it), so saving one that has it takes it off every other.
 */
export function upsertIncome(list: Income[], income: Income): Income[] {
  const clean = cleanIncome(income);
  if (!clean) return list;
  const others = list.map((i) => (clean.isSalary && i.id !== clean.id && i.isSalary ? withoutUndefined({ ...i, isSalary: undefined }) : i));
  return others.some((i) => i.id === clean.id) ? others.map((i) => (i.id === clean.id ? clean : i)) : [...others, clean];
}

/** A fresh id, made on this device: the list is one field, so nothing else can hand one out. */
export const newIncomeId = () => `inc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

/** The most days `fridayBefore` brings one forward: a Sunday to its Friday. */
export const WEEKEND_DAYS = 2;

export const fridayBefore = (date: Date) => {
  const weekday = date.getDay();
  return weekday === 6 ? addDays(date, -1) : weekday === 0 ? addDays(date, -WEEKEND_DAYS) : date;
};

/**
 * The icon an income is shown with: its category's; one whose category has no icon, or is gone, falls back to its stored
 * kind's.
 */
export function incomeIcon(income: Pick<Income, "kind" | "categoryId">, categories: readonly Category[]): string {
  const category = income.categoryId ? categories.find((c) => c.id === income.categoryId) : undefined;
  return category?.icon?.trim() || KIND_ICON[income.kind] || KIND_ICON.other;
}
