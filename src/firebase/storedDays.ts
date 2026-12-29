import { storedDay } from "../shared/utils/dates";

/** The fields that hold a day, by collection; every other date is a moment and stays as it is. `storedDays.test.ts` holds it to the types. */
export const DAY_FIELDS: Record<string, readonly string[]> = {
  transactions: ["date"],
  investmentGoals: ["deadline"],
  investmentContributions: ["date"],
  bills: ["anchorDate"],
  billPayments: ["paidDate"],
  debts: ["date", "dueDate", "forgiven.date"],
  debtPayments: ["date"],
  businessEntries: ["date"],
};

function atPath(row: Record<string, unknown>, [field, ...inner]: string[]): Record<string, unknown> {
  const value = row[field];
  if (!value) return row;
  const read = inner.length > 0 ? atPath(value as Record<string, unknown>, inner) : storedDay(value);
  return read === value ? row : { ...row, [field]: read };
}

/**
 * A record with its days as they were written, wherever the device is (`storedDay`); itself when none reads otherwise. For what
 * is SHOWN and COMPARED: every read from the server that looks at a date goes through it, never the copy kept on the device.
 */
export const withItsDays = <T extends object>(name: string, row: T): T =>
  (DAY_FIELDS[name] ?? []).reduce<Record<string, unknown>>((made, path) => atPath(made, path.split(".")), row as Record<string, unknown>) as T;
