import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

// The real data layer on the in-memory Firestore, with an account written in Greece and a device somewhere else.

vi.mock("../demo/demoMode", async (importOriginal) => ({ ...(await importOriginal<object>()), isDemo: () => true }));
vi.mock("./config", () => ({ db: {} }));
const disk = vi.hoisted(() => ({ current: new Map<string, unknown>() }));
vi.mock("../lib/localStore", () => ({
  localGet: async (key: string) => structuredClone(disk.current.get(key)),
  localSet: async (key: string, value: unknown) => void disk.current.set(key, structuredClone(value)),
  localDelete: async (key: string) => void disk.current.delete(key),
  localDeletePrefix: async () => {},
}));

import { memoryCollection, resetMemoryFirestore } from "../demo/memoryFirestore";
import { isAfterReading } from "../shared/utils/balance";
import { toISODay } from "../shared/utils/dates";
import type { BusinessEntry, Debt, InvestmentContribution, Transaction } from "../shared/types/IndexTypes";
import { getBusinessEntries } from "./business";
import { deleteContribution, getAllContributions, getBillPayments, getBills, getDebtPayments, getDebts, getDebtsByIds, getInvestmentGoals, getTransactions, placeGoalMoney } from "./firestore";
import { OWNED_COLLECTIONS } from "./ownedCollections";
import { DAY_FIELDS, withItsDays } from "./storedDays";

const U = "u1";
/** 1 August 2026 as a phone in Greece stores it, and the moment the record was typed. */
const FIRST = new Date("2026-07-31T21:00:00Z");
const TYPED = new Date("2026-08-01T09:00:00Z");
const own = { userId: U, createdAt: TYPED, updatedAt: TYPED };
const mirror = { ...own, amount: 50, type: "investment", goalId: "g1", isInvestmentTransaction: true, contributionType: "deposit", date: FIRST };

let T = Date.UTC(2026, 7, 1, 12);
beforeEach(() => {
  // The user document a start-up shares is kept for a few seconds by the clock.
  T += 3_600_000;
  vi.useFakeTimers({ now: T, toFake: ["Date"] });
  disk.current = new Map();
  resetMemoryFirestore({
    users: { u1: { id: U } },
    transactions: { "t-out": { ...own, amount: 50, type: "expense", date: FIRST }, "t-c1": mirror },
    investmentGoals: { g1: { ...own, name: "Trip", targetAmount: 500, deadline: FIRST } },
    investmentContributions: { c1: { ...own, goalId: "g1", amount: 50, contributionType: "deposit", date: FIRST } },
    bills: { b1: { ...own, name: "Water", amount: 40, anchorDate: FIRST } },
    billPayments: { p1: { ...own, billId: "b1", periodKey: "2026-08", amount: 40, paidDate: FIRST } },
    debts: { d1: { ...own, person: "Maria", amount: 300, date: FIRST, dueDate: FIRST, forgiven: { amount: 10, date: FIRST }, rateReviewedAt: FIRST } },
    debtPayments: { r1: { ...own, debtId: "d1", amount: 50, date: FIRST } },
    businessEntries: { e1: { ...own, businessId: "s1", date: FIRST } },
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe.each(["Europe/Athens", "Europe/Rome", "Europe/London", "America/New_York", "Australia/Sydney"])("an account written in Greece, opened in %s", (zone) => {
  beforeEach(() => void vi.stubEnv("TZ", zone));

  it("every list has the day that was written, and moments stay moments", async () => {
    const [[tx], [goal], [put], [bill], [paid], [debt], [repaid], [closing]] = await Promise.all([getTransactions(U), getInvestmentGoals(U), getAllContributions(U), getBills(U), getBillPayments(U), getDebts(U), getDebtPayments(U), getBusinessEntries(U)]);
    const days = [tx.date, goal.deadline, put.date, bill.anchorDate, paid.paidDate, debt.date, debt.dueDate, debt.forgiven?.date, repaid.date, (closing as BusinessEntry).date];
    expect(days.map(toISODay)).toEqual(Array(10).fill("2026-08-01"));
    expect([debt.rateReviewedAt, debt.createdAt, tx.createdAt]).toEqual([FIRST, TYPED, TYPED]);
    expect(debt.forgiven?.amount).toBe(10);
  });

  it("an expense typed after that day's reading moves the balance, one typed before it does not", async () => {
    const [tx] = await getTransactions(U);
    expect([new Date("2026-08-01T07:00:00Z"), new Date("2026-08-01T10:00:00Z")].map((reading) => isAfterReading(tx, reading))).toEqual([true, false]);
  });

  it("the copy on the device and the documents on the server keep what was written; a second open reads the same", async () => {
    const first = await getTransactions(U);
    const kept = disk.current.get(`sync:${U}:transactions`) as { rows: Transaction[] };
    expect(kept.rows.map((r) => r.date)).toEqual([FIRST, FIRST]);
    expect(memoryCollection("transactions")["t-out"].date).toEqual(FIRST);
    vi.setSystemTime((T += 3_600_000));
    expect(await getTransactions(U)).toEqual(first);
  });

  it("a contribution deleted takes its own transaction with it", async () => {
    const [put] = await getAllContributions(U);
    expect(await deleteContribution(U, put)).toEqual({ transactionId: "t-c1" });
    expect(Object.keys(memoryCollection("transactions"))).toEqual(["t-out"]);
  });

  it("records asked for by id, and a goal's money to be placed, have the same day", async () => {
    const { debts, payments } = await getDebtsByIds(U, ["d1"]);
    expect([debts[0].date, debts[0].dueDate, payments[0].date].map(toISODay)).toEqual(Array(3).fill("2026-08-01"));
    const seen: string[] = [];
    await placeGoalMoney(U, ["g1"], (records) => {
      seen.push(...records.contributions.map((c) => toISODay(c.date)), ...records.transactions.map((tx) => toISODay(tx.date)));
      throw new Error("seen");
    }).catch(() => {});
    expect(seen).toEqual(["2026-08-01", "2026-08-01"]);
  });
});

describe("the list of day fields", () => {
  /** What each kind of record is typed as, and the dates of it that are moments. */
  const TYPES: Record<string, string> = { transactions: "Transaction", investmentGoals: "InvestmentGoal", investmentContributions: "InvestmentContribution", bills: "Bill", billPayments: "BillPayment", debts: "Debt", debtPayments: "DebtPayment", businessEntries: "BusinessEntry", categories: "Category" };
  const MOMENTS = ["createdAt", "updatedAt", "completedAt", "rateReviewedAt"];
  const FOLDER = join(__dirname, "..", "shared", "types");
  const source = readdirSync(FOLDER)
    .map((file) => readFileSync(join(FOLDER, file), "utf8"))
    .join("\n")
    .replace(/\r/g, "");
  const fieldsOf = (type: string) => [...source.split(`export interface ${type} `)[1].split("\n}")[0].matchAll(/^ {2}(\w+)\??: (Date|DebtForgiveness)\b/gm)].map(([, name, kind]) => (kind === "Date" ? name : `${name}.date`));

  it("names every date of every collection that is not a moment", () => {
    expect(Object.keys(TYPES).sort()).toEqual(OWNED_COLLECTIONS.filter((name) => name !== "budgets").sort());
    for (const [name, type] of Object.entries(TYPES)) expect([name, fieldsOf(type).filter((f) => !MOMENTS.includes(f)).sort()]).toEqual([name, [...(DAY_FIELDS[name] ?? [])].sort()]);
  });

  it("a record with nothing to change is the same object, without a date too", () => {
    vi.stubEnv("TZ", "Europe/Athens");
    const debt = { id: "d", date: FIRST, forgiven: undefined } as unknown as Debt;
    expect(withItsDays("debts", debt)).toBe(debt);
    const category = { id: "k" };
    expect(withItsDays("categories", category)).toBe(category);
    vi.stubEnv("TZ", "Europe/Rome");
    const put = { id: "c", amount: 5 } as InvestmentContribution;
    expect(withItsDays("investmentContributions", put)).toBe(put);
  });
});
