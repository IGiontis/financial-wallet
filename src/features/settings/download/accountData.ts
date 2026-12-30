import { getBusinessEntries } from "../../../firebase/business";
import { getAllContributions, getBillPayments, getBills, getCategories, getDebtPayments, getDebts, getInvestmentGoals, getTransactions, getUser } from "../../../firebase/firestore";
import { toISODay, two } from "../../../shared/utils/dates";

/** Kept on the user document by the sync alone (`syncList`): nothing of the user's. */
const SYNC_FIELDS = new Set(["syncDeletes", "syncResetAt"]);

/** The reader's own clock with its offset, "2026-12-18T00:00:00+02:00": in UTC a day kept as local midnight would read as the one before. */
export function localStamp(date: Date): string | null {
  if (Number.isNaN(date.getTime())) return null;
  const minutes = -date.getTimezoneOffset();
  const offset = `${minutes < 0 ? "-" : "+"}${two(Math.floor(Math.abs(minutes) / 60))}:${two(Math.abs(minutes) % 60)}`;
  return `${toISODay(date)}T${two(date.getHours())}:${two(date.getMinutes())}:${two(date.getSeconds())}${offset}`;
}

/** As it goes into the file: every date, a Firestore Timestamp's too, as `localStamp`. */
function plain(value: unknown): unknown {
  if (value instanceof Date) return localStamp(value);
  if (Array.isArray(value)) return value.map(plain);
  if (!value || typeof value !== "object") return value;
  if (typeof (value as { toDate?: unknown }).toDate === "function") return localStamp((value as { toDate: () => Date }).toDate());
  return Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, plain(inner)]));
}

/**
 * Everything the account holds, for keeping: the profile with its workspace (cards, readings, incomes, plan, limits, businesses) and
 * every list, as stored. Each list asks only for what changed since it was last read (`syncedList`), so it costs about one read each;
 * with no connection it is the device's copy. One list that cannot be read fails the whole: a file with a hole would look complete.
 * The old `budgets` documents are left out: the limits live in the workspace.
 */
export async function accountData(userId: string, now = new Date()): Promise<Record<string, unknown>> {
  const [user, transactions, categories, bills, billPayments, investmentGoals, investmentContributions, debts, debtPayments, businessEntries] = await Promise.all([
    getUser(userId),
    getTransactions(userId),
    getCategories(userId),
    getBills(userId),
    getBillPayments(userId),
    getInvestmentGoals(userId),
    getAllContributions(userId),
    getDebts(userId),
    getDebtPayments(userId),
    getBusinessEntries(userId),
  ]);
  const profile = Object.fromEntries(Object.entries(user ?? {}).filter(([key]) => !SYNC_FIELDS.has(key)));
  return plain({ app: "MyFiWallet", format: 1, savedAt: now, profile, transactions, categories, bills, billPayments, investmentGoals, investmentContributions, debts, debtPayments, businessEntries }) as Record<string, unknown>;
}

export const accountDataFile = async (userId: string, now = new Date()) => new Blob([JSON.stringify(await accountData(userId, now), null, 2)], { type: "application/json" });
