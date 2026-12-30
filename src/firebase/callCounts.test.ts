import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { allLanded, endOfTest, settle, wrapper } from "../test/queuedApp";
import { fs, type Data } from "../test/queuedServer";

// What each step asks of Firestore, counted at the facade: every document and query read, every batch written. Beside each
// count, that the answer is still the server's own.

const seen = vi.hoisted(() => ({ reads: [] as string[], failing: undefined as string | undefined }));
vi.mock("./firestoreApi", async () => {
  const { api } = (await import("../test/queuedServer")).fs;
  return {
    ...api,
    getDoc: (ref: { path: string }) => {
      seen.reads.push(ref.path);
      return ref.path === seen.failing ? Promise.reject(Object.assign(new Error("unavailable"), { code: "unavailable" })) : api.getDoc(ref as Parameters<typeof api.getDoc>[0]);
    },
    getDocFromServer: (ref: Parameters<typeof api.getDocFromServer>[0]) => {
      seen.reads.push(ref.path);
      return api.getDocFromServer(ref);
    },
    getDocs: async (q: Parameters<typeof api.getDocs>[0]) => {
      const snap = await api.getDocs(q);
      seen.reads.push(`${q.name}?${q.filters.map((f) => f.field).join("&")} → ${snap.size}`);
      return snap;
    },
  };
});
vi.mock("./config", () => ({ db: {}, auth: {} }));
vi.mock("../shared/hooks/useAuth", () => ({ useAuth: () => ({ currentUser: { uid: "u1" } }) }));
vi.mock("../lib/localStore", async () => (await import("../test/queuedServer")).fs.localStore);

import { DEFAULT_CATEGORIES } from "./defaultCategories";
import { deleteContribution, deleteTransaction, getAllContributions, getBillPayments, getBills, getCategories, getDebtPayments, getDebts, getInvestmentGoals, getTransactions, getUser, saveWorkspaceValue, undoArrival, unmarkBillPaid } from "./firestore";
import { seedDefaultCategories } from "./seedCategories";
import { mirrorOf } from "../features/budget/goalSpending";
import { useBills } from "../features/bills/useBills";
import { useInvestmentGoals } from "../features/budget/useInvestments";
import { useDebts } from "../features/debts/useDebts";
import { useCategories, useTransactions } from "../features/transactions/hooks/useTransactions";
import { useWorkspace } from "../shared/hooks/useWorkspaceSetting";
import type { InvestmentContribution, Transaction } from "../shared/types/IndexTypes";

const U = "u1";
const DAY = 24 * 60 * 60 * 1000;
let now = new Date(2027, 0, 15, 12).getTime();
const day = (d: number) => new Date(2026, 11, d);
const mine = { userId: U, createdAt: day(1), updatedAt: day(1) };
const LISTS = [getTransactions, getBills, getBillPayments, getDebts, getDebtPayments, getInvestmentGoals, getAllContributions];
const allLists = () => Promise.all(LISTS.map((read) => read(U)));

const reads = (of: string) => seen.reads.filter((read) => read.startsWith(of));
const user = () => fs.state.server.get("users/u1")!;
const paths = (name: string) => [...fs.state.server.keys()].filter((path) => path.startsWith(`${name}/`)).sort();
/** A later opening of the app on the same device. */
const later = (ms: number) => {
  vi.setSystemTime((now += ms));
  seen.reads.length = 0;
  fs.state.commits.length = 0;
};
const landed = () => vi.waitUntil(() => fs.state.queue.length === 0 && !fs.state.sending, { interval: 2 });
const open = (seed: Record<string, Data>) => fs.reset({ "users/u1": { id: U, currency: "EUR" }, ...seed });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  // Later at every test: the shared reads of the user's document go by the clock.
  later(DAY);
  seen.failing = undefined;
  localStorage.clear();
});
afterEach(endOfTest);

describe("the user's document at an opening of the app", () => {
  const seed = { "transactions/t1": { ...mine, type: "expense", amount: 12, date: day(2) }, "transactions/t2": { ...mine, type: "expense", amount: 30, date: day(3) } };

  it("is read once for the profile and every list, on a first opening and on a later one", async () => {
    open(seed);
    for (const opening of ["first", "later"]) {
      later(DAY);
      const [profile, lists] = await Promise.all([getUser(U), allLists()]);
      expect(reads("users/"), opening).toEqual(["users/u1"]);
      expect(seen.reads, opening).toHaveLength(1 + LISTS.length);
      expect(profile).toMatchObject({ currency: "EUR" });
      expect(lists[0].map((t) => t.id)).toEqual(["t1", "t2"]);
    }
  });

  it("is read once on a page too, the lists asked for before the settings", async () => {
    open(seed);
    const page = renderHook(() => [useTransactions(), useBills(), useDebts(), useWorkspace()], { wrapper });
    await waitFor(() => expect(page.result.current.every((query) => query.isSuccess)).toBe(true));
    expect(reads("users/")).toEqual(["users/u1"]);
  });

  it("read for the profile, it still tells the lists what another device deleted", async () => {
    open(seed);
    await allLists();
    later(DAY);
    fs.elsewhere({ "transactions/t1": null });
    const [, lists] = await Promise.all([getUser(U), allLists()]);
    expect(reads("users/")).toHaveLength(1);
    expect(lists[0].map((t) => t.id)).toEqual(["t2"]);
  });

  it("asked for by the app itself is never an earlier answer", async () => {
    open(seed);
    await Promise.all([getUser(U), allLists()]);
    fs.elsewhere({ "users/u1": { currency: "USD" } });
    expect(await getUser(U)).toMatchObject({ currency: "USD" });
    await getUser(U);
    expect(reads("users/")).toHaveLength(3);
  });

  it("asked of the server is one read of it, with what this device has queued on top — or an error, never the device's copy", async () => {
    open(seed);
    await getUser(U);
    later(DAY);
    fs.elsewhere({ "users/u1": { currency: "USD" } });
    fs.state.ackMs = 50;
    void saveWorkspaceValue(U, "planner-skip", ["a"]);
    expect(await getUser(U, true)).toMatchObject({ currency: "USD", workspace: { "planner-skip": ["a"] } });
    expect(reads("users/")).toEqual(["users/u1"]);
    await landed();
    fs.signal(false);
    await expect(getUser(U, true)).rejects.toThrow();
    expect(await getUser(U)).toMatchObject({ currency: "USD" });
  });

  it("read while a delete of the last visit was still queued, is asked again: the record stays away", async () => {
    open(seed);
    await allLists();
    later(DAY);
    fs.state.ackMs = 20;
    fs.state.queue.push({
      ops: [
        { kind: "delete", path: "transactions/t1" },
        { kind: "update", path: "users/u1", data: [[["syncDeletes", "transactions__t1"], fs.api.serverTimestamp()]] },
      ],
      answer: () => {},
    });
    void fs.send();
    const [, rows] = await Promise.all([getUser(U), getTransactions(U)]);
    expect(rows.map((t) => t.id)).toEqual(["t2"]);
    expect(paths("transactions")).toEqual(["transactions/t2"]);
    expect(reads("users/")).toHaveLength(2);
  });

  it("offline, its old answer is not what the lists go by once the connection is back", async () => {
    open(seed);
    await Promise.all([getUser(U), allLists()]);
    later(DAY);
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    fs.signal(false);
    await getUser(U);
    fs.elsewhere({ "transactions/t1": null });
    online.mockReturnValue(true);
    fs.signal(true);
    expect((await getTransactions(U)).map((t) => t.id)).toEqual(["t2"]);
  });
});

describe("a return to the app", () => {
  // What every page has open (the menu's badge, «+», the settings), and what each adds to it.
  const useLayout = () => [useTransactions(), useCategories(), useWorkspace(), useBills()];
  // The Goals page too: each card looks for what is still owed on it (`CoveredMark`).
  const useGoalsAndDebts = () => [...useLayout(), useInvestmentGoals(), useDebts()];
  const debt = { ...mine, person: "Nikos", direction: "i_owe", amount: 50, date: day(2), isSettled: false };
  const seed = {
    "transactions/t1": { ...mine, type: "expense", amount: 12, date: day(2) },
    "categories/c1": { ...mine, name: "Mine", type: "expense" },
    "categories/ready": { ...mine, userId: null, isDefault: true, name: "Food", type: "expense" },
    "bills/b1": { ...mine, name: "Rent", amount: 300, categoryId: "c1", frequency: "monthly", dueDay: 5, isActive: true, anchorDate: day(1) },
    "billPayments/p1": { ...mine, billId: "b1", periodKey: "2026-12", amount: 300, paidDate: day(5) },
    "debts/d1": debt,
    "debtPayments/dp1": { ...mine, debtId: "d1", amount: 10, date: day(6) },
    "investmentGoals/g1": { ...mine, name: "Trip", goalType: "targeted", targetAmount: 500, isActive: true, isCompleted: false },
    "investmentContributions/c1": { ...mine, goalId: "g1", amount: 80, date: day(3), type: "deposit" },
  };
  const onPage = async (page: typeof useGoalsAndDebts) => {
    open(seed);
    const view = renderHook(page, { wrapper });
    await waitFor(() => expect(view.result.current.every((query) => !!query.data)).toBe(true));
    await allLanded();
    return view.result;
  };
  const comeBack = async () => {
    later(3 * 60 * 1000);
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    // The asking starts a moment after the event; only then is there something to wait for.
    await settle();
    await allLanded();
  };

  it.each([
    ["Overview and Goals", useGoalsAndDebts, 8],
    ["Transactions", useLayout, 4],
  ])("on %s reads the user's document and one record a list (the newest, in the overlap), and changes nothing", async (_name, page, lists) => {
    const shown = await onPage(page);
    const before = shown.current.map((query) => query.data);
    await comeBack();
    expect(reads("users/")).toEqual(["users/u1"]);
    expect(seen.reads.filter((read) => read.includes("userId&updatedAt → 1"))).toHaveLength(lists);
    expect(seen.reads).toHaveLength(1 + lists);
    shown.current.forEach((query, i) => expect(query.data).toBe(before[i]));
  });

  it("one bill paid on the phone: that bill alone is new", async () => {
    const shown = await onPage(useGoalsAndDebts);
    const [, , , , goalsBefore, debtsBefore] = shown.current.map((query) => query.data);
    const paidDate = new Date(now);
    const periodKey = `${paidDate.getFullYear()}-${String(paidDate.getMonth() + 1).padStart(2, "0")}`;
    fs.elsewhere({ "billPayments/p2": { ...mine, billId: "b1", periodKey, amount: 300, paidDate } });
    await comeBack();
    expect(seen.reads).toHaveLength(9);
    expect((shown.current[3].data as { isPaidThisPeriod: boolean }[])[0].isPaidThisPeriod).toBe(true);
    expect(shown.current[4].data).toBe(goalsBefore);
    expect(shown.current[5].data).toBe(debtsBefore);
  });
});

describe("the log of deletions, past its keeping time", () => {
  const OLD = "transactions__long-ago";
  const FRESH = "transactions__yesterday";

  it.each([
    ["the lists alone", () => allLists()],
    ["the profile with them", () => Promise.all([getUser(U), allLists()])],
  ])("is pruned with one write, %s", async (_name, start) => {
    open({ "transactions/t1": { ...mine, type: "expense", amount: 12, date: day(2) } });
    await allLists();
    later(DAY);
    user().syncDeletes = { [OLD]: new Date(now - 90 * DAY), [FRESH]: new Date(now - DAY) };
    await start();
    await landed();
    expect(fs.state.commits).toEqual([["update users/u1"]]);
    expect(Object.keys(user().syncDeletes as Data)).toEqual([FRESH]);

    later(DAY);
    await start();
    await landed();
    expect(fs.state.commits).toEqual([]);
  });

  it("is pruned again when a later read finds more", async () => {
    open({});
    await allLists();
    for (let visit = 0; visit < 2; visit++) {
      later(DAY);
      user().syncDeletes = { [`${OLD}-${visit}`]: new Date(now - 90 * DAY), [FRESH]: new Date(now - DAY) };
      await allLists();
      await landed();
      expect(fs.state.commits).toEqual([["update users/u1"]]);
      expect(Object.keys(user().syncDeletes as Data)).toEqual([FRESH]);
    }
  });
});

describe("the ready-made categories on a first opening", () => {
  const defaults = Object.fromEntries(DEFAULT_CATEGORIES.map((cat, i) => [`categories/def-${i}`, { ...cat, createdAt: day(1), updatedAt: day(1) }]));
  const own = { "categories/mine": { ...mine, isDefault: false, name: "Pets", type: "expense" } };
  const names = async () => (await getCategories(U)).map((c) => `${c.name}|${c.type}`).sort();
  const everyName = [...DEFAULT_CATEGORIES.map((c) => `${c.name}|${c.type}`), "Pets|expense"].sort();
  const queries = () => reads("categories?isDefault");

  it("are read once, for the seed and the list together", async () => {
    open({ ...defaults, ...own });
    const [, shown] = await Promise.all([seedDefaultCategories(), names()]);
    expect(queries()).toEqual([`categories?isDefault → ${DEFAULT_CATEGORIES.length}`]);
    expect(shown).toEqual(everyName);
    expect(fs.state.commits).toEqual([]);
  });

  it("are not read again by a page opened after the seed", async () => {
    open({ ...defaults, ...own });
    await seedDefaultCategories();
    expect(await names()).toEqual(everyName);
    await seedDefaultCategories();
    expect(queries()).toHaveLength(1);
  });

  it("missing some, the seed adds exactly those, and the list has them", async () => {
    const { "categories/def-0": _a, "categories/def-5": _b, ...rest } = defaults;
    void [_a, _b];
    open({ ...rest, ...own });
    await seedDefaultCategories();
    expect(fs.state.commits.map((ops) => ops.length)).toEqual([2]);
    expect(await names()).toEqual(everyName);
  });

  it("with a list kept from before, the seed still asks the server what is there", async () => {
    open({ ...defaults, ...own });
    await names();
    for (const path of ["categories/def-3"]) fs.state.server.delete(path);
    fs.state.cache.delete("categories/def-3");
    await seedDefaultCategories();
    expect(queries()).toHaveLength(2);
    expect(fs.state.commits.map((ops) => ops.length)).toEqual([1]);
  });

  it("a failed read is told to both, and the next one asks afresh", async () => {
    open({ ...defaults, ...own });
    vi.spyOn(console, "error").mockImplementation(() => {});
    const whole = fs.state.server;
    // A server that cannot be walked: the query fails for whoever waits on it.
    fs.state.server = { entries: whole.entries.bind(whole) } as unknown as typeof whole;
    const [seeded, shown] = await Promise.allSettled([seedDefaultCategories(), names()]);
    fs.state.server = whole;
    expect([seeded.status, shown.status]).toEqual(["fulfilled", "rejected"]);
    expect(localStorage.getItem("categories-seeded-version")).toBeNull();
    expect(await names()).toEqual(everyName);
  });
});

describe("deleting one deposit", () => {
  /** Two years of a goal: 24 deposits of different amounts, and four moves of 50 that only their kind, day or card tells apart. */
  const seed: Record<string, Data> = {};
  const add = (id: string, amount: number, contributionType: string, date: Date, extra: Data = {}) => {
    const move = { ...mine, goalId: "g1", amount, contributionType, date, ...extra };
    seed[`investmentContributions/c-${id}`] = move;
    seed[`transactions/t-${id}`] = { ...move, type: "investment", isInvestmentTransaction: true };
  };
  for (let i = 0; i < 24; i++) add(`m${i}`, 100 + i, "deposit", day(1 + i));
  add("a", 50, "deposit", day(10), { accountId: "alpha" });
  add("b", 50, "deposit", day(10), { accountId: "beta" });
  add("c", 50, "withdrawal", day(10));
  add("d", 50, "deposit", day(11));

  it("reads the goal's records of that amount, not its history", async () => {
    open(seed);
    const c = { id: "c-m7", ...seed["investmentContributions/c-m7"] } as unknown as InvestmentContribution;
    expect(await deleteContribution(U, c)).toEqual({ transactionId: "t-m7" });
    expect(seen.reads).toEqual(["transactions?userId&goalId&amount → 1"]);
    expect(fs.state.commits).toEqual([["delete investmentContributions/c-m7", "delete transactions/t-m7", "update users/u1"]]);
  });

  it("finds the same record as in the whole history, for every one of them", async () => {
    for (const path of Object.keys(seed).filter((p) => p.startsWith("investmentContributions/"))) {
      open(seed);
      const c = { ...seed[path], id: path.split("/")[1] } as unknown as InvestmentContribution;
      const whole = Object.entries(seed).flatMap(([p, data]) => (p.startsWith("transactions/") ? [{ ...data, id: p.split("/")[1] } as unknown as Transaction] : []));
      const { transactionId } = await deleteContribution(U, c);
      expect(transactionId).toBe(mirrorOf(c, whole)!.id);
      expect(transactionId).toBe(c.id.replace("c-", "t-"));
      expect(paths("transactions")).toHaveLength(whole.length - 1);
    }
  });
});

describe("undoing an income's «Ήρθε»", () => {
  it("looks for its record and nothing else: the word about it goes with no read of the user's document", async () => {
    const words = { "income:i1:2026-12-10": { state: "received" }, "income:i2:2026-12-05": { state: "skipped" } };
    open({ "users/u1": { id: U, currency: "EUR", workspace: { "planner-occurrences": words } }, "transactions/t1": { ...mine, type: "income", amount: 900, date: day(10), incomeId: "i1" } });
    await undoArrival(U, ["t1"], { map: "planner-occurrences", time: "income:i1:2026-12-10" });
    expect(seen.reads).toEqual(["transactions/t1"]);
    expect(fs.state.commits).toEqual([["delete transactions/t1", "update users/u1", "update users/u1"]]);
    expect(paths("transactions")).toEqual([]);
    expect(user().workspace).toEqual({ "planner-occurrences": { "income:i2:2026-12-05": { state: "skipped" } } });
  });
});

describe("undoing a bill's payment", () => {
  const seed = {
    "bills/b1": { ...mine, name: "Power", amount: 80 },
    "transactions/t1": { ...mine, type: "expense", amount: 80, date: day(10), billId: "b1" },
    "billPayments/p1": { ...mine, billId: "b1", periodKey: "2026-12", amount: 80, transactionId: "t1" },
    // Three months in one: the payment and the two rows it settled.
    "transactions/t2": { ...mine, type: "expense", amount: 300, date: day(12), billId: "b1" },
    "billPayments/p2": { ...mine, billId: "b1", periodKey: "2026-09", amount: 300, transactionId: "t2", covers: ["p3", "p4"] },
    "billPayments/p3": { ...mine, billId: "b1", periodKey: "2026-08", amount: 0, coveredBy: "p2" },
    "billPayments/p4": { ...mine, billId: "b1", periodKey: "2026-07", amount: 0, coveredBy: "p2" },
  };
  const left = () => [...paths("billPayments"), ...paths("transactions")];
  beforeEach(() => open(seed));

  it("an ordinary one, from its expense: the payment is read once", async () => {
    await deleteTransaction(U, "t1", { userId: U, paymentId: "p1" });
    expect(seen.reads).toEqual(["billPayments/p1"]);
    expect(left()).toEqual(["billPayments/p2", "billPayments/p3", "billPayments/p4", "transactions/t2"]);
  });

  it("many months at once, from its expense: the payment once, and each month it settled", async () => {
    await deleteTransaction(U, "t2", { userId: U, paymentId: "p2" });
    expect(seen.reads).toEqual(["billPayments/p2", "billPayments/p3", "billPayments/p4"]);
    expect(left()).toEqual(["billPayments/p1", "transactions/t1"]);
  });

  it("the payment not on the device: found by its expense, with no read of its own", async () => {
    await deleteTransaction(U, "t2", { userId: U });
    expect(seen.reads).toEqual(["billPayments?userId&transactionId → 1", "billPayments/p3", "billPayments/p4"]);
    expect(left()).toEqual(["billPayments/p1", "transactions/t1"]);
  });

  it("the payment gone on another device: its expense goes alone", async () => {
    fs.state.server.delete("billPayments/p1");
    await deleteTransaction(U, "t1", { userId: U, paymentId: "p1" });
    expect(fs.state.commits).toEqual([["delete transactions/t1", "update users/u1"]]);
    expect(fs.state.refused).toEqual([]);
  });

  it("the payment could not be read, nor its months known: nothing is deleted", async () => {
    seen.failing = "billPayments/p2";
    await expect(deleteTransaction(U, "t2", { userId: U, paymentId: "p2" })).rejects.toThrow();
    expect(left()).toHaveLength(6);
    // Known from the screen, they go with it.
    await deleteTransaction(U, "t2", { userId: U, paymentId: "p2", covers: ["p3", "p4"] });
    expect(left()).toEqual(["billPayments/p1", "transactions/t1"]);
  });

  it("from the bill: only what the batch names is asked for", async () => {
    await unmarkBillPaid(U, { id: "p1", transactionId: "t1", covers: undefined });
    expect(seen.reads).toEqual(["transactions/t1"]);
    seen.reads.length = 0;
    await unmarkBillPaid(U, { id: "p2", transactionId: "t2", covers: ["p3", "p4"] });
    expect(seen.reads).toEqual(["transactions/t2", "billPayments/p3", "billPayments/p4"]);
    expect(left()).toEqual([]);
  });
});
