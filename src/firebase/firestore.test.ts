import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { expectedByAccount, goalHeldTotal, projectedTotal, readCheckIns, type BalanceCheckIn, type MoneyAccount } from "../features/accounts/accountsUtils";
import { monthlyFlows } from "../features/analytics/analyticsUtils";
import { calculateMetrics, calculateMoneyLeft } from "../features/overview/overviewUtils";
import { buildLedger } from "../features/transactions/ledger";
import { computeGoalStats } from "../features/budget/investmentsUtils";
import type { InvestmentContribution, InvestmentGoal, Transaction } from "../shared/types/IndexTypes";
import { OWNED_COLLECTIONS } from "./ownedCollections";
import { ACCOUNT_DELETING, endAccountDeletion } from "./deletionGate";
import { createCategories, createUser, saveWorkspaceValue } from "./firestore";
import { createContributionWithTransaction, createTransaction, deleteAllUserData,deleteBill, deleteContribution, deleteInvestmentGoal, deleteTransaction, deleteTransfer, markBillCleared, markBillPaid, syncDebtCash, unmarkBillPaid, updateBillPayment, updateTransaction, writeGoalMoney } from "./firestore";
import type { DebtCashRecord } from "../features/debts/debtCash";
import { debtCashDrift, debtCashRecords } from "../features/debts/debtCash";
import { recordLock } from "../features/transactions/linkedRecords";
import { CoveredRepaidError, createCoveredFunding, deleteClosedDebts, deleteDebt, getDebtsByIds, resetUserData, type CoveredErase } from "./firestore";
import { computeDebtStatus, debtsByPerson } from "../features/debts/debtsUtils";
import { coveredFundingVars } from "../features/budget/coveredFunding";
import { goalLoans } from "../features/budget/goalLoans";
import { pairOldGoalSpends, tieToWrite } from "../features/budget/goalSpending";
import type { Debt, DebtPayment } from "../shared/types/IndexTypes";
import { createElement, type ReactNode } from "react";
import { act, renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { goalExpenseEdit, movedToPart } from "../features/budget/goalExpenseEdit";
import { investmentKeys, useDeleteGoal, useGoalMoney } from "../features/budget/useInvestments";

// What these pin down is what gets *deleted together*: a goal with its contributions and their mirrored transactions, a
// bill's expense with its payment, an account with every collection of the user's. Whatever is left behind keeps counting.

type Data = Record<string, unknown>;
interface Ref {
  kind: "doc";
  col: string;
  id: string;
}
type Op = ["set" | "update", Ref, Data] | ["delete", Ref];

const fs = vi.hoisted(() => {
  const store = new Map<string, Map<string, Data>>();
  const batches: Op[][] = [];
  let auto = 0;
  // As the security rules do: a missing document has no owner, so deleting it is refused, with its whole batch, and so is reading it.
  const rules = { strictDeletes: false, deniedCollections: new Set<string>() };
  const serverReads: string[] = [];
  const hooks: { afterServerRead?: (col: string) => void; pendingWrites?: () => void } = {};

  const table = (col: string) => {
    let t = store.get(col);
    if (!t) store.set(col, (t = new Map()));
    return t;
  };
  const ref = (col: string, id: string): Ref => ({ kind: "doc", col, id });
  const apply = (op: Op) => {
    const [kind, r] = op;
    if (kind === "delete") table(r.col).delete(r.id);
    else if (kind === "set") table(r.col).set(r.id, { ...op[2] });
    else {
      const current = table(r.col).get(r.id);
      if (!current) throw new Error(`No document to update: ${r.col}/${r.id}`);
      // `deleteField()` takes the field off, as the server does.
      table(r.col).set(r.id, Object.fromEntries(Object.entries({ ...current, ...op[2] }).filter(([, v]) => v !== "DELETE_FIELD")));
    }
  };

  return {
    store,
    batches,
    table,
    rules,
    serverReads,
    hooks,
    reset: () => {
      store.clear();
      batches.length = 0;
      serverReads.length = 0;
      delete hooks.afterServerRead;
      delete hooks.pendingWrites;
      auto = 0;
      rules.strictDeletes = false;
      rules.deniedCollections.clear();
    },
    api: {
      collection: (_db: unknown, name: string) => ({ kind: "collection", col: name }),
      doc: (parent: { kind: string; col: string }, col?: string, id?: string) => (parent.kind === "collection" ? ref(parent.col, `auto-${++auto}`) : ref(col!, id!)),
      query: (col: { col: string }, ...filters: { field: string; value: unknown }[]) => ({ col: col.col, filters }),
      where: (field: string, _op: string, value: unknown) => ({ field, value }),
      getDocs: async (q: { col: string; filters: { field: string; value: unknown }[] }) => {
        if (rules.deniedCollections.has(q.col)) throw Object.assign(new Error("PERMISSION_DENIED"), { code: "permission-denied" });
        const docs = [...table(q.col).entries()]
          .filter(([, d]) => q.filters.every((f) => d[f.field] === f.value))
          .map(([id, d]) => ({ id, ref: ref(q.col, id), data: () => d }));
        return { docs, size: docs.length };
      },
      getDoc: async (r: Ref) => {
        if (rules.strictDeletes && !table(r.col).has(r.id)) throw Object.assign(new Error("PERMISSION_DENIED"), { code: "permission-denied" });
        return { exists: () => table(r.col).has(r.id), data: () => table(r.col).get(r.id) };
      },
      // The server's answer: the same store here. `serverReads` lets a test
      // act between one read and the next, as another device would.
      getDocsFromServer: async (q: { col: string; filters: { field: string; value: unknown }[] }) => {
        // A collection the live rules have no block for: every read of it is refused.
        if (rules.deniedCollections.has(q.col)) throw Object.assign(new Error("PERMISSION_DENIED"), { code: "permission-denied" });
        const docs = [...table(q.col).entries()]
          .filter(([, d]) => q.filters.every((f) => d[f.field] === f.value))
          .map(([id, d]) => ({ id, ref: ref(q.col, id), data: () => d }));
        serverReads.push(q.col);
        hooks.afterServerRead?.(q.col);
        return { docs, size: docs.length };
      },
      getDocFromServer: async (r: Ref) => {
        serverReads.push(`${r.col}/${r.id}`);
        return { exists: () => table(r.col).has(r.id), data: () => table(r.col).get(r.id) };
      },
      waitForPendingWrites: async () => {
        hooks.pendingWrites?.();
      },
      setDoc: async (r: Ref, d: Data) => apply(["set", r, d]),
      updateDoc: async (r: Ref, d: Data) => apply(["update", r, d]),
      deleteDoc: async (r: Ref) => {
        if (rules.strictDeletes && !table(r.col).has(r.id)) throw Object.assign(new Error("PERMISSION_DENIED"), { code: "permission-denied" });
        apply(["delete", r]);
      },
      addDoc: async (c: { col: string }, d: Data) => {
        const r = ref(c.col, `auto-${++auto}`);
        apply(["set", r, d]);
        return r;
      },
      writeBatch: () => {
        const ops: Op[] = [];
        return {
          set: (r: Ref, d: Data) => ops.push(["set", r, d]),
          update: (r: Ref, d: Data) => ops.push(["update", r, d]),
          delete: (r: Ref) => ops.push(["delete", r]),
          commit: async () => {
            if (rules.strictDeletes && ops.some(([kind, r]) => kind === "delete" && !table(r.col).has(r.id))) throw Object.assign(new Error("PERMISSION_DENIED"), { code: "permission-denied" });
            batches.push(ops);
            ops.forEach(apply);
          },
        };
      },
      serverTimestamp: () => "SERVER_TIME",
      deleteField: () => "DELETE_FIELD",
    },
  };
});

vi.mock("firebase/firestore", () => fs.api);
vi.mock("./config", () => ({ db: {} }));
vi.mock("../shared/hooks/useAuth", () => ({ useAuth: () => ({ currentUser: { uid: "u1" } }) }));
// The delta sync's own bookkeeping is tested in `deltaSync.test.ts`; here
// only what reaches the collections matters.
// `resets`: how many batches had gone at each `noteReset`.
const noted = vi.hoisted(() => ({ deleted: [] as [string, string, string[]][], resets: [] as number[] }));
vi.mock("./syncList", async () => ({
  ...(await import("../test/syncListStub")).syncListStub((...gone) => void noted.deleted.push(gone)),
  noteReset: async () => void noted.resets.push(fs.batches.length),
}));


const put = (col: string, id: string, data: Data) => fs.table(col).set(id, data);
const ids = (col: string) => [...fs.table(col).keys()].sort();
const rows = <T,>(col: string) => [...fs.table(col).entries()].map(([id, d]) => ({ ...d, id }) as T);

beforeEach(() => fs.reset());
afterEach(() => vi.restoreAllMocks());

// ─── A goal, and what it holds ───────────────────────────────────────────────

const day = (d: number) => new Date(2026, 5, d);

/** A contribution and its mirror, written the way `useAddContribution` writes them. */
function contribute(goalId: string, id: string, amount: number, type: "deposit" | "withdrawal", date: Date, fromGoalsPage: boolean, userId = "u1") {
  put("investmentContributions", `c-${id}`, { userId, goalId, amount, contributionType: type, date });
  put("transactions", `t-${id}`, {
    userId,
    amount,
    type: "investment",
    categoryId: "",
    date,
    description: goalId,
    isInvestmentTransaction: true,
    isGoalTransaction: fromGoalsPage,
    goalId,
    goalName: goalId,
    contributionType: type,
  });
}

function seedGoals() {
  const goal = (id: string, userId = "u1") => put("investmentGoals", id, { userId, name: id, goalType: "targeted", isActive: true, isCompleted: false, createdAt: day(1) });
  // A: a Goals-page goal holding €500 (600 in, 100 out).
  goal("gA");
  contribute("gA", "a1", 400, "deposit", day(2), true);
  contribute("gA", "a2", 200, "deposit", day(3), true);
  contribute("gA", "a3", 100, "withdrawal", day(4), true);
  // B: another Goals-page goal, €200.
  goal("gB");
  contribute("gB", "b1", 200, "deposit", day(2), true);
  // C: an Investments-page goal — its money has left for a broker, not "in goals".
  goal("gC");
  contribute("gC", "c1", 300, "deposit", day(2), false);
  // Someone else's goal with the same id must never be touched.
  put("transactions", "t-other", { userId: "u2", goalId: "gA", amount: 999, isInvestmentTransaction: true, isGoalTransaction: true, contributionType: "deposit", date: day(2) });
  put("investmentContributions", "c-other", { userId: "u2", goalId: "gA", amount: 999, contributionType: "deposit", date: day(2) });
  // And an ordinary expense.
  put("transactions", "t-coffee", { userId: "u1", amount: 3, type: "expense", categoryId: "food", date: day(5), description: "Coffee" });
}

/** The balance invariant: what Banks & cash counts as "in goals" is exactly what the remaining goals say they hold. */
function heldVsSaved() {
  const userTx = rows<Transaction>("transactions").filter((t) => t.userId === "u1");
  const contributions = rows<InvestmentContribution>("investmentContributions").filter((c) => c.userId === "u1");
  const goals = rows<InvestmentGoal>("investmentGoals").filter((g) => g.userId === "u1");
  // A goal is a Goals-page goal when its contributions were mirrored as goal transactions.
  const goalsPage = new Set(userTx.filter((t) => t.isGoalTransaction).map((t) => t.goalId));
  const saved = goals.filter((g) => goalsPage.has(g.id)).reduce((sum, g) => sum + computeGoalStats(g, contributions.filter((c) => c.goalId === g.id)).totalSaved, 0);
  return { held: goalHeldTotal(userTx), saved };
}

describe("deleteInvestmentGoal", () => {
  it("deletes the goal, its contributions and their mirrored transactions in one batch", async () => {
    seedGoals();

    const deleted = await deleteInvestmentGoal("u1", "gA");

    expect(fs.batches).toHaveLength(1);
    const deletedPaths = fs.batches[0].map(([, r]) => `${r.col}/${r.id}`).sort();
    expect(deletedPaths).toEqual(
      [
        "investmentContributions/c-a1",
        "investmentContributions/c-a2",
        "investmentContributions/c-a3",
        "investmentGoals/gA",
        "transactions/t-a1",
        "transactions/t-a2",
        "transactions/t-a3",
      ].sort(),
    );
    expect(deleted.contributionIds.sort()).toEqual(["c-a1", "c-a2", "c-a3"]);
    expect(deleted.transactionIds.sort()).toEqual(["t-a1", "t-a2", "t-a3"]);

    // Everything else stays: the other goals, their records, the coffee, and
    // another user's documents that happen to carry the same goal id.
    expect(ids("investmentGoals")).toEqual(["gB", "gC"]);
    expect(ids("investmentContributions")).toEqual(["c-b1", "c-c1", "c-other"]);
    expect(ids("transactions")).toEqual(["t-b1", "t-c1", "t-coffee", "t-other"]);
  });

  it("leaves nothing counted as 'in goals' for a goal that is gone", async () => {
    seedGoals();
    // Before: A's €500 and B's €200 — and Banks & cash agrees.
    expect(heldVsSaved()).toEqual({ held: 700, saved: 700 });

    await deleteInvestmentGoal("u1", "gA");

    // After: only B's €200, on both sides. Deleting the goal document alone
    // left `held` at 700 against `saved` 200 — €500 short on every balance.
    expect(heldVsSaved()).toEqual({ held: 200, saved: 200 });
  });

  it("stays under the 500-write batch limit, with the goal in the last batch", async () => {
    put("investmentGoals", "gBig", { userId: "u1", name: "Big", goalType: "targeted", isActive: true, isCompleted: false, createdAt: day(1) });
    for (let i = 0; i < 300; i++) contribute("gBig", `n${i}`, 10, "deposit", day(2), true);

    await deleteInvestmentGoal("u1", "gBig");

    expect(fs.batches.length).toBeGreaterThan(1);
    for (const batch of fs.batches) expect(batch.length).toBeLessThan(500);
    // A failure part-way leaves the goal on screen to be deleted again.
    const last = fs.batches.at(-1)!;
    expect(last.at(-1)![1]).toEqual({ kind: "doc", col: "investmentGoals", id: "gBig" });
    expect(ids("investmentGoals")).toEqual([]);
    expect(ids("investmentContributions")).toEqual([]);
    expect(ids("transactions")).toEqual([]);
  });

  it("refuses without a connection, and deletes nothing", async () => {
    seedGoals();
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);

    await expect(deleteInvestmentGoal("u1", "gA")).rejects.toThrow(/connection/);
    expect(fs.batches).toHaveLength(0);
    expect(ids("investmentGoals")).toEqual(["gA", "gB", "gC"]);
  });

  // A second run names the goal the first one already deleted; the live rules refuse a delete of a missing document and fail
  // the whole batch. Why the screen must never start it twice (`useOnceMutation`, `DeleteButton`).
  describe("run twice (a second press while the first is running)", () => {
    it("the second run is refused although the first deleted everything", async () => {
      seedGoals();
      fs.rules.strictDeletes = true;

      const first = deleteInvestmentGoal("u1", "gA");
      const second = deleteInvestmentGoal("u1", "gA");

      await expect(first).resolves.toBeDefined();
      await expect(second).rejects.toMatchObject({ code: "permission-denied" });
      // …and yet the goal and all it held went with the first.
      expect(ids("investmentGoals")).toEqual(["gB", "gC"]);
      expect(ids("investmentContributions")).toEqual(["c-b1", "c-c1", "c-other"]);
    });

    it("a run after the first one finished is refused too: the goal it names is gone", async () => {
      seedGoals();
      fs.rules.strictDeletes = true;

      await deleteInvestmentGoal("u1", "gA");
      await expect(deleteInvestmentGoal("u1", "gA")).rejects.toMatchObject({ code: "permission-denied" });
      expect(fs.batches).toHaveLength(1);
    });
  });

  // The fix, through the screen's own hook (`useDeleteGoal` → `useOnceMutation`)
  // against the same strict rules: the second press is never a second batch.
  describe("from the screen (useDeleteGoal), under the live rules", () => {
    const setup = () => {
      const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
      const goals = rows<InvestmentGoal>("investmentGoals").filter((g) => g.userId === "u1");
      client.setQueryData(investmentKeys.goals("u1"), goals);
      const wrapper = ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client }, children);
      const { result } = renderHook(() => useDeleteGoal(), { wrapper });
      const listed = () => (client.getQueryData<InvestmentGoal[]>(investmentKeys.goals("u1")) ?? []).map((g) => g.id).sort();
      return { result, listed };
    };

    it("pressed twice while it runs: one batch, both presses hear the same success, no error", async () => {
      seedGoals();
      fs.rules.strictDeletes = true;
      const { result, listed } = setup();

      let first!: Promise<unknown>;
      let second!: Promise<unknown>;
      act(() => {
        first = result.current.mutateAsync("gA");
        second = result.current.mutateAsync("gA");
      });
      await act(async () => {
        await expect(first).resolves.toBeDefined();
        await expect(second).resolves.toBeDefined();
      });

      expect(fs.batches).toHaveLength(1);
      expect(ids("investmentGoals")).toEqual(["gB", "gC"]);
      expect(listed()).toEqual(["gB", "gC"]);
    });

    it("refused (offline): it says so, and the goal stays on screen and in the store", async () => {
      seedGoals();
      fs.rules.strictDeletes = true;
      vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
      const { result, listed } = setup();

      let attempt!: Promise<unknown>;
      act(() => {
        attempt = result.current.mutateAsync("gA");
      });
      await act(async () => {
        await expect(attempt).rejects.toThrow(/connection/);
      });

      expect(fs.batches).toHaveLength(0);
      expect(listed()).toEqual(["gA", "gB", "gC"]);
      expect(ids("investmentGoals")).toEqual(["gA", "gB", "gC"]);
    });
  });
});

describe("deleteContribution", () => {
  it("takes exactly one matching mirror with it", async () => {
    // Two identical deposits on the same day are interchangeable: one goes.
    contribute("gA", "x1", 50, "deposit", day(2), true);
    contribute("gA", "x2", 50, "deposit", day(2), true);
    // Same goal, different amount or day or direction: not its mirror.
    contribute("gA", "y1", 60, "deposit", day(2), true);
    contribute("gA", "y2", 50, "deposit", day(3), true);
    contribute("gA", "y3", 50, "withdrawal", day(2), true);

    const result = await deleteContribution("u1", { id: "c-x1", userId: "u1", goalId: "gA", amount: 50, contributionType: "deposit", date: day(2) } as InvestmentContribution);

    expect(fs.batches).toHaveLength(1);
    expect(ids("investmentContributions")).not.toContain("c-x1");
    expect(["t-x1", "t-x2"]).toContain(result.transactionId);
    // One of the pair is gone, the other and every non-match remain.
    expect(ids("transactions").filter((id) => id === "t-x1" || id === "t-x2")).toHaveLength(1);
    expect(ids("transactions")).toEqual(expect.arrayContaining(["t-y1", "t-y2", "t-y3"]));
  });

  it("deletes the contribution alone when it never had a mirror", async () => {
    put("investmentContributions", "c-old", { userId: "u1", goalId: "gA", amount: 20, contributionType: "deposit", date: day(1) });

    const result = await deleteContribution("u1", { id: "c-old", userId: "u1", goalId: "gA", amount: 20, contributionType: "deposit", date: day(1) } as InvestmentContribution);

    expect(result.transactionId).toBeNull();
    expect(ids("investmentContributions")).toEqual([]);
  });
});

// ─── A bill's expense and its payment ────────────────────────────────────────

function seedPaidBill() {
  put("bills", "b1", { userId: "u1", name: "Power", amount: 80 });
  put("transactions", "t-bill", { userId: "u1", amount: 80, type: "expense", categoryId: "c1", date: day(10), description: "Power", billId: "b1" });
  put("billPayments", "p1", { userId: "u1", billId: "b1", periodKey: "2026-06", amount: 80, paidDate: day(10), transactionId: "t-bill" });
  put("billPayments", "p-other", { userId: "u1", billId: "b1", periodKey: "2026-05", amount: 75, paidDate: day(1), transactionId: "t-may" });
}

describe("deleteTransaction", () => {
  it("deletes a bill's expense and its payment in one batch", async () => {
    seedPaidBill();

    await deleteTransaction("u1", "t-bill", { userId: "u1", paymentId: "p1" });

    expect(fs.batches).toHaveLength(1);
    expect(ids("transactions")).toEqual([]);
    expect(ids("billPayments")).toEqual(["p-other"]);
  });

  it("still deletes the expense when another device already removed the payment the screen knew", async () => {
    seedPaidBill();
    fs.rules.strictDeletes = true; // production: a missing document fails the batch
    fs.table("billPayments").delete("p1");

    await deleteTransaction("u1", "t-bill", { userId: "u1", paymentId: "p1" });

    expect(ids("transactions")).toEqual([]);
    expect(ids("billPayments")).toEqual(["p-other"]);
  });

  it("finds the payment by its transaction when the screen did not know it", async () => {
    seedPaidBill();

    await deleteTransaction("u1", "t-bill", { userId: "u1" });

    expect(ids("billPayments")).toEqual(["p-other"]);
    expect(ids("transactions")).toEqual([]);
  });

  it("deletes an ordinary expense on its own", async () => {
    seedPaidBill();
    put("transactions", "t-coffee", { userId: "u1", amount: 3, type: "expense" });

    noted.deleted.length = 0;
    await deleteTransaction("u1", "t-coffee");

    expect(ids("transactions")).toEqual(["t-bill"]);
    expect(ids("billPayments")).toEqual(["p-other", "p1"]);
    // Other devices are told, or they would go on showing it.
    expect(noted.deleted).toEqual([["u1", "transactions", ["t-coffee"]]]);
  });

  it("refuses without a connection", async () => {
    seedPaidBill();
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);

    await expect(deleteTransaction("u1", "t-bill", { userId: "u1", paymentId: "p1" })).rejects.toThrow(/connection/);
    expect(ids("billPayments")).toEqual(["p-other", "p1"]);
  });
});

describe("updateTransaction", () => {
  it("corrects a bill's payment with its expense, leaving the period alone", async () => {
    seedPaidBill();

    await updateTransaction("t-bill", { amount: 95, date: day(12), description: "Power (June)" }, { userId: "u1", paymentId: "p1" });

    expect(fs.batches).toHaveLength(1);
    expect(fs.table("transactions").get("t-bill")).toMatchObject({ amount: 95, date: day(12), description: "Power (June)" });
    expect(fs.table("billPayments").get("p1")).toMatchObject({ amount: 95, paidDate: day(12), periodKey: "2026-06" });
    // The other month's payment is not this expense's.
    expect(fs.table("billPayments").get("p-other")).toMatchObject({ amount: 75 });
  });

  it("leaves payments alone for an ordinary transaction", async () => {
    seedPaidBill();
    put("transactions", "t-coffee", { userId: "u1", amount: 3, type: "expense" });

    await updateTransaction("t-coffee", { amount: 4 });

    // One write in all: the record's own.
    expect(fs.batches.map((writes) => writes.length)).toEqual([1]);
    expect(fs.table("transactions").get("t-coffee")).toMatchObject({ amount: 4 });
    expect(fs.table("billPayments").get("p1")).toMatchObject({ amount: 80 });
  });
});

// ─── Deleting a bill: its payments go, its expenses stay ─────────────────────

describe("deleteBill", () => {
  const ACCOUNTS: MoneyAccount[] = [
    { id: "eb", name: "Eurobank", kind: "bank", main: true },
    { id: "rev", name: "Revolut", kind: "bank" },
  ];
  // Read at noon on the 1st, before every record below.
  const CHECK_IN: BalanceCheckIn = { id: "ci", at: new Date(2026, 5, 1, 12).toISOString(), amounts: { eb: 400, rev: 100 } };

  /** Power: three paid months and one settled outside the app; Water: one; plus a coffee and a salary. */
  function seedBills() {
    put("bills", "b1", { userId: "u1", name: "Power", amount: 80 });
    put("bills", "b2", { userId: "u1", name: "Water", amount: 30 });
    const paid = (paymentId: string, txId: string, billId: string, amount: number, d: number, periodKey: string, accountId?: string) => {
      put("transactions", txId, { userId: "u1", amount, type: "expense", categoryId: "utilities", date: day(d), description: billId, billId, ...(accountId ? { accountId } : {}) });
      put("billPayments", paymentId, { userId: "u1", billId, periodKey, amount, paidDate: day(d), transactionId: txId });
    };
    paid("p1", "t1", "b1", 80, 2, "2026-03");
    paid("p2", "t2", "b1", 75, 3, "2026-04", "rev");
    paid("p3", "t3", "b1", 92, 4, "2026-05");
    // Settled outside the app: a payment with no expense behind it.
    put("billPayments", "p4", { userId: "u1", billId: "b1", periodKey: "2026-02", amount: 80, paidDate: day(1) });
    paid("pw", "tw", "b2", 30, 5, "2026-06");
    put("transactions", "t-coffee", { userId: "u1", amount: 3, type: "expense", categoryId: "food", date: day(6), description: "Coffee" });
    put("transactions", "t-salary", { userId: "u1", amount: 1000, type: "income", categoryId: "salary", date: day(7), description: "Salary" });
    // Someone else's payment under the same bill id is never touched.
    put("billPayments", "p-theirs", { userId: "u2", billId: "b1", periodKey: "2026-03", amount: 50, paidDate: day(2) });
  }

  /** Every figure the screens show, from the app's own functions. */
  function screens() {
    const txs = rows<Transaction>("transactions").filter((t) => t.userId === "u1");
    const metrics = calculateMetrics(txs);
    const ledger = buildLedger(txs, { from: day(1), to: day(30), now: day(30) });
    const latest = readCheckIns([CHECK_IN], ACCOUNTS, txs).at(-1)!;
    const flows = monthlyFlows(txs, day(1), day(30));
    return {
      overview: { income: metrics.totalIncome, expenses: metrics.totalExpenses, left: calculateMoneyLeft(txs) },
      transactions: { in: ledger.in, out: ledger.out, net: ledger.net, count: ledger.count },
      accounts: { total: projectedTotal(latest, txs), byAccount: expectedByAccount(ACCOUNTS, latest, txs) },
      analytics: { income: flows.reduce((s, m) => s + m.income, 0), expenses: flows.reduce((s, m) => s + m.expenses, 0) },
    };
  }

  /** The same figures summed by hand from the records seeded above. */
  const BY_HAND = (() => {
    const bills = 80 + 75 + 92 + 30;
    const expenses = bills + 3;
    return {
      overview: { income: 1000, expenses, left: 1000 - expenses },
      transactions: { in: 1000, out: expenses, net: 1000 - expenses, count: 6 },
      // Revolut paid the €75; every other record lands on the main account.
      accounts: { total: 400 + 100 + 1000 - expenses, byAccount: { eb: 400 + 1000 - (expenses - 75), rev: 100 - 75 } },
      analytics: { income: 1000, expenses },
    };
  })();

  it("deletes the bill and all its payments in one batch, and leaves every expense", async () => {
    seedBills();
    const expensesBefore = rows("transactions");

    const { paymentIds } = await deleteBill("u1", "b1");

    expect(fs.batches).toHaveLength(1);
    expect(fs.batches[0].map(([kind, r]) => `${kind} ${r.col}/${r.id}`)).toEqual([
      "delete billPayments/p1",
      "delete billPayments/p2",
      "delete billPayments/p3",
      "delete billPayments/p4",
      "delete bills/b1",
    ]);
    expect(paymentIds.sort()).toEqual(["p1", "p2", "p3", "p4"]);
    expect(ids("bills")).toEqual(["b2"]);
    expect(ids("billPayments")).toEqual(["p-theirs", "pw"]);
    // The expenses are untouched, field for field — `billId` included.
    expect(rows("transactions")).toEqual(expensesBefore);
    expect(fs.table("transactions").get("t1")).toMatchObject({ billId: "b1", amount: 80 });
  });

  it("changes no total on Overview, Transactions, Banks & cash or Analytics", async () => {
    seedBills();
    expect(screens()).toEqual(BY_HAND);

    await deleteBill("u1", "b1");

    // Before and after both agree with the sum by hand.
    expect(screens()).toEqual(BY_HAND);
  });

  it("does not fail when another device already deleted one of the payments", async () => {
    seedBills();
    fs.rules.strictDeletes = true; // production: a missing document fails the batch
    fs.table("billPayments").delete("p2"); // this device's list still shows it

    const { paymentIds } = await deleteBill("u1", "b1");

    expect(paymentIds.sort()).toEqual(["p1", "p3", "p4"]);
    expect(fs.batches.flat().map(([, r]) => r.id)).not.toContain("p2");
    expect(ids("bills")).toEqual(["b2"]);
    expect(ids("billPayments")).toEqual(["p-theirs", "pw"]);
    expect(screens()).toEqual(BY_HAND);
  });

  it("tells other devices exactly what it removed, after the commit", async () => {
    seedBills();
    noted.deleted.length = 0;

    await deleteBill("u1", "b1");

    const logged = Object.fromEntries(noted.deleted.map(([user, list, listIds]) => [`${user} ${list}`, [...listIds].sort()]));
    expect(logged).toEqual({ "u1 bills": ["b1"], "u1 billPayments": ["p1", "p2", "p3", "p4"] });
    // A second way: what the log names is what left the store, and nothing else did.
    const removed = (col: string, before: string[]) => before.filter((id) => !ids(col).includes(id));
    expect(removed("billPayments", ["p1", "p2", "p3", "p4", "p-theirs", "pw"])).toEqual(logged["u1 billPayments"]);
    expect(removed("transactions", ["t1", "t2", "t3", "tw", "t-coffee", "t-salary"])).toEqual([]);
  });

  it("logs nothing when the batch is refused", async () => {
    seedBills();
    fs.rules.strictDeletes = true;
    fs.table("bills").delete("b1"); // gone already: the rules refuse the batch
    noted.deleted.length = 0;

    await expect(deleteBill("u1", "b1")).rejects.toThrow(/PERMISSION_DENIED/);
    expect(noted.deleted).toEqual([]);
    expect(ids("billPayments")).toEqual(["p-theirs", "p1", "p2", "p3", "p4", "pw"]);
  });

  it("deletes a bill never paid on its own, logging no payments", async () => {
    put("bills", "b9", { userId: "u1", name: "New", amount: 10 });
    noted.deleted.length = 0;

    const { paymentIds } = await deleteBill("u1", "b9");

    expect(paymentIds).toEqual([]);
    expect(fs.batches.map((b) => b.map(([, r]) => `${r.col}/${r.id}`))).toEqual([["bills/b9"]]);
    expect(noted.deleted).toEqual([["u1", "bills", ["b9"]]]);
  });

  it("stays under the 500-write batch limit, with the bill in the last batch", async () => {
    put("bills", "bBig", { userId: "u1", name: "Rent", amount: 500 });
    for (let i = 0; i < 600; i++) put("billPayments", `pb${i}`, { userId: "u1", billId: "bBig", periodKey: `k${i}`, amount: 1, paidDate: day(1) });

    await deleteBill("u1", "bBig");

    expect(fs.batches.length).toBeGreaterThan(1);
    for (const batch of fs.batches) expect(batch.length).toBeLessThan(500);
    expect(fs.batches.at(-1)!.at(-1)![1]).toEqual({ kind: "doc", col: "bills", id: "bBig" });
    expect(fs.batches.flat()).toHaveLength(601);
    expect(ids("billPayments")).toEqual([]);
  });

  it("refuses without a connection, and deletes nothing", async () => {
    seedBills();
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);

    await expect(deleteBill("u1", "b1")).rejects.toThrow(/connection/);
    expect(fs.batches).toHaveLength(0);
    expect(ids("billPayments")).toEqual(["p-theirs", "p1", "p2", "p3", "p4", "pw"]);
  });

  it("leaves expenses that edit and delete on their own once their bill is gone", async () => {
    seedBills();
    await deleteBill("u1", "b1");
    fs.rules.strictDeletes = true;
    fs.batches.length = 0;

    // What `useTransactions` sends for a row with a `billId` and no payment on screen.
    await updateTransaction("t1", { amount: 81 }, { userId: "u1" });
    await deleteTransaction("u1", "t3", { userId: "u1" });

    expect(fs.table("transactions").get("t1")).toMatchObject({ amount: 81, billId: "b1" });
    expect(ids("transactions")).not.toContain("t3");
    expect(fs.batches.flat().map(([kind, r]) => `${kind} ${r.col}/${r.id}`)).toEqual(["update transactions/t1", "delete transactions/t3"]);
    expect(ids("billPayments")).toEqual(["p-theirs", "pw"]);
  });

  it("leaves account deletion able to remove everything that is left", async () => {
    seedBills();
    put("users", "u1", { id: "u1" });
    await deleteBill("u1", "b1");
    fs.rules.strictDeletes = true;

    try {
      const wipe = await deleteAllUserData("u1");
      expect(wipe.leftovers).toBe(0);
      expect(wipe.profile).toBe(true);
    } finally {
      endAccountDeletion();
    }
    for (const col of OWNED_COLLECTIONS) expect(rows<{ userId?: string }>(col).filter((d) => d.userId === "u1")).toEqual([]);
    expect(ids("billPayments")).toEqual(["p-theirs"]);
  });
});

// ─── Ids chosen before the write ─────────────────────────────────────────────

describe("user text is cleaned on the way in", () => {
  it("stores names and notes without stray spaces, at any depth, and leaves ids alone", async () => {
    await createTransaction("u1", { amount: 5, type: "expense", categoryId: "c", date: day(1), description: "  Σκι   διακοπές  ", notes: "  α  \n\n\n  β " }, "tx-clean");
    expect(fs.table("transactions").get("tx-clean")).toMatchObject({ description: "Σκι διακοπές", notes: "α\n\nβ", categoryId: "c" });

    await markBillPaid("u1", { id: "b1", name: " Ρεύμα   ΔΕΗ ", amount: 80, categoryId: "c1" }, "2026-06", day(10), undefined, undefined, { paymentId: "pay-clean", transactionId: "tx-bill-clean" });
    expect(fs.table("transactions").get("tx-bill-clean")).toMatchObject({ description: "Ρεύμα ΔΕΗ" });
  });
});

describe("creating under an id made up front", () => {
  it("writes each document under the id the screen already shows", async () => {
    const id = await createTransaction("u1", { amount: 5, type: "expense", categoryId: "c", date: day(1), description: "Bread" }, "tx-chosen");
    expect(id).toBe("tx-chosen");
    expect(fs.table("transactions").get("tx-chosen")).toMatchObject({ userId: "u1", amount: 5 });

    await markBillPaid("u1", { id: "b1", name: "Power", amount: 80, categoryId: "c1" }, "2026-06", day(10), undefined, undefined, { paymentId: "pay-chosen", transactionId: "tx-bill-chosen" });
    expect(fs.table("billPayments").get("pay-chosen")).toMatchObject({ transactionId: "tx-bill-chosen", amount: 80 });
    expect(fs.table("transactions").get("tx-bill-chosen")).toMatchObject({ billId: "b1", amount: 80 });

    await createContributionWithTransaction(
      "u1",
      { goalId: "gA", amount: 50, contributionType: "deposit", date: day(2) },
      { amount: 50, type: "investment", categoryId: "", date: day(2), description: "A", goalId: "gA" },
      { contributionId: "c-chosen", transactionId: "t-chosen" },
    );
    expect(ids("investmentContributions")).toEqual(["c-chosen"]);
    expect(fs.table("transactions").get("t-chosen")).toMatchObject({ goalId: "gA" });
  });
});

// ─── Account deletion ────────────────────────────────────────────────────────

describe("deleteAllUserData", () => {
  // As production: a delete of a document that is not there is refused.
  beforeEach(() => {
    fs.rules.strictDeletes = true;
  });
  // The deletion leaves the write gate shut on purpose; the other tests here write.
  afterEach(() => endAccountDeletion());

  const fill = (perCollection = 1) => {
    for (const col of OWNED_COLLECTIONS) {
      for (let i = 0; i < perCollection; i++) put(col, `${col}-mine-${i}`, { userId: "u1" });
      put(col, `${col}-theirs`, { userId: "u2" });
    }
    put("users", "u1", { id: "u1" });
    put("users", "u2", { id: "u2" });
  };
  const everythingOf = (userId: string) => OWNED_COLLECTIONS.flatMap((col) => rows<{ userId?: string }>(col).filter((d) => d.userId === userId));

  it("removes every owned collection and the profile, and nobody else's", async () => {
    fill();
    const wipe = await deleteAllUserData("u1");

    for (const col of OWNED_COLLECTIONS) expect(ids(col)).toEqual([`${col}-theirs`]);
    expect(ids("users")).toEqual(["u2"]);
    // Counted a second way: one per collection, nothing came back.
    expect(wipe).toEqual({ deleted: OWNED_COLLECTIONS.length, leftovers: 0, profile: true });
    expect(everythingOf("u1")).toEqual([]);
  });

  it("still deletes the account when the rules refuse a collection the owner has not opened yet", async () => {
    // A new collection is dead until its rules are pasted in the console. Nobody could have written there, so the refused read
    // means "nothing of yours" and must not sink the whole deletion.
    fill();
    fs.table("businessEntries").clear();
    fs.rules.deniedCollections.add("businessEntries");
    const wipe = await deleteAllUserData("u1");
    for (const col of OWNED_COLLECTIONS.filter((c) => c !== "businessEntries")) expect(ids(col)).toEqual([`${col}-theirs`]);
    expect(ids("users")).toEqual(["u2"]);
    // Counted a second way: one per collection the rules let it read.
    expect(wipe).toEqual({ deleted: OWNED_COLLECTIONS.length - 1, leftovers: 0, profile: true });
  });

  it("still fails on any other refusal — a real error is never read as \"nothing there\"", async () => {
    fill();
    fs.hooks.afterServerRead = (col) => {
      if (col === "bills") throw Object.assign(new Error("UNAVAILABLE"), { code: "unavailable" });
    };
    await expect(deleteAllUserData("u1")).rejects.toMatchObject({ code: "unavailable" });
    expect(ids("users")).toContain("u1");
  });

  it("leaves the shared default categories, which carry no userId", async () => {
    fill();
    put("categories", "default-food", { isDefault: true, userId: null, name: "Food" });
    await deleteAllUserData("u1");
    expect(ids("categories")).toEqual(["categories-theirs", "default-food"]);
  });

  it("deletes in batches of 450 at most, the profile on its own after them", async () => {
    fill(500); // 4 500 documents
    const wipe = await deleteAllUserData("u1");
    expect(wipe.deleted).toBe(500 * OWNED_COLLECTIONS.length);
    expect(fs.batches.every((b) => b.length <= 450)).toBe(true);
    expect(fs.batches.reduce((n, b) => n + b.length, 0)).toBe(wipe.deleted);
    // The profile is never inside a batch: missing, it would sink the batch with it.
    expect(fs.batches.flat().some(([, r]) => r.col === "users")).toBe(false);
    expect(ids("users")).toEqual(["u2"]);
  });

  it("sweeps again and removes what arrived after the first sweep, counting it", async () => {
    fill();
    // Another device's queued write lands while the first sweep is under way.
    let landed = 0;
    fs.hooks.afterServerRead = (col) => {
      if (col === "bills" && landed++ === 0) put("transactions", "late", { userId: "u1" });
    };
    const wipe = await deleteAllUserData("u1");
    expect(ids("transactions")).toEqual(["transactions-theirs"]);
    expect(wipe).toEqual({ deleted: OWNED_COLLECTIONS.length, leftovers: 1, profile: true });
    // Read from the server only — never a copy that may still hold deleted documents.
    // Sweeps: the first, the leftover, the one that deletes the profile, the empty one.
    expect(fs.serverReads.filter((r) => r === "transactions")).toHaveLength(4);
    expect(fs.serverReads.filter((r) => r === "users/u1")).toHaveLength(4);
  });

  it("catches a profile written back after it was deleted (another tab still open)", async () => {
    fill();
    let transactionReads = 0;
    fs.hooks.afterServerRead = (col) => {
      // The third sweep starts after the profile went: another tab's save puts it back.
      if (col === "transactions" && ++transactionReads === 3) put("users", "u1", { id: "u1", workspace: { planner: 1 } });
    };
    const wipe = await deleteAllUserData("u1");
    expect(ids("users")).toEqual(["u2"]);
    expect(wipe).toEqual({ deleted: OWNED_COLLECTIONS.length, leftovers: 1, profile: true });
  });

  it("gives up, before the profile, when documents keep coming back", async () => {
    fill();
    let n = 0;
    fs.hooks.afterServerRead = (col) => {
      if (col === "debts") put("debts", `again-${n++}`, { userId: "u1" });
    };
    await expect(deleteAllUserData("u1")).rejects.toMatchObject({ code: "account/leftovers" });
    // The profile is still there: the account can be deleted again.
    expect(ids("users")).toEqual(["u1", "u2"]);
  });

  it("refuses the app's own writes while it runs, so a seeder or a save cannot put anything back", async () => {
    fill();
    const attempts: Promise<unknown>[] = [];
    fs.hooks.afterServerRead = (col) => {
      if (col !== "transactions") return;
      // What the running app does: a new expense, a planner save, a profile
      // made for a Google sign-in, the category seed's batch.
      attempts.push(createTransaction("u1", { amount: 5, type: "expense", categoryId: "c", date: new Date(), description: "coffee" } as never, "t-new"));
      attempts.push(saveWorkspaceValue("u1", "planner", { salary: 1 }));
      attempts.push(createUser("u1", { email: "a@b.c", username: "u1", firstName: "A", lastName: "B", locale: "el" }));
      attempts.push(createCategories("u1", { name: "Mine", icon: "x", color: "y" } as never, ["expense"]));
    };
    const wipe = await deleteAllUserData("u1");
    const settled = await Promise.allSettled(attempts);
    expect(settled.length).toBeGreaterThan(0);
    expect(settled.every((s) => s.status === "rejected" && (s.reason as { code?: string }).code === ACCOUNT_DELETING)).toBe(true);
    expect(everythingOf("u1")).toEqual([]);
    expect(ids("users")).toEqual(["u2"]);
    expect(wipe.leftovers).toBe(0);
  });

  it("does not name a profile that is not there (the rules would refuse it)", async () => {
    for (const col of OWNED_COLLECTIONS) put(col, `${col}-mine`, { userId: "u1" });
    const wipe = await deleteAllUserData("u1");
    expect(wipe).toEqual({ deleted: OWNED_COLLECTIONS.length, leftovers: 0, profile: false });
    expect(everythingOf("u1")).toEqual([]);
  });

  it("is safe to run again after it stopped half-way", async () => {
    fill();
    // The first try is refused at its second sweep.
    let refused = false;
    fs.hooks.afterServerRead = (col) => {
      if (!refused && fs.serverReads.length > OWNED_COLLECTIONS.length) {
        refused = true;
        throw Object.assign(new Error("unavailable"), { code: "unavailable", col });
      }
    };
    await expect(deleteAllUserData("u1")).rejects.toMatchObject({ code: "unavailable" });
    expect(ids("users")).toEqual(["u1", "u2"]);
    endAccountDeletion();

    const again = await deleteAllUserData("u1");
    expect(again).toEqual({ deleted: 0, leftovers: 0, profile: true });
    expect(everythingOf("u1")).toEqual([]);
    expect(ids("users")).toEqual(["u2"]);
  });

  it("lets this device's queued writes land first, so the sweep sees them", async () => {
    fill();
    fs.hooks.pendingWrites = () => put("bills", "queued-offline", { userId: "u1" });
    const wipe = await deleteAllUserData("u1");
    expect(ids("bills")).toEqual(["bills-theirs"]);
    expect(wipe.deleted).toBe(OWNED_COLLECTIONS.length + 1);
  });
});

// ─── Undoing or correcting a bill's payment ───────────────────────────────────

describe("a bill payment whose expense is gone", () => {
  // His Claude subscription: the payment still pointed at an expense deleted
  // long before, the undo named it, and the rules refused the whole write.
  const payment = { id: "p1", transactionId: "t-gone", covers: undefined };
  beforeEach(() => {
    fs.rules.strictDeletes = true;
    put("billPayments", "p1", { userId: "u1", billId: "b1", amount: 250, transactionId: "t-gone" });
  });

  it("is undone: the payment goes, and no delete names the missing expense", async () => {
    const notedBefore = noted.deleted.length;
    await unmarkBillPaid("u1", payment);
    expect(ids("billPayments")).toEqual([]);
    expect(fs.batches[0].map(([kind, r]) => `${kind} ${r.col}/${r.id}`)).toEqual(["delete billPayments/p1"]);
    // The payment is logged for the other devices; the missing expense is not.
    expect(noted.deleted.slice(notedBefore)).toEqual([["u1", "billPayments", ["p1"]]]);
  });

  it("is not undone without a connection: like every delete, it waits", async () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    await expect(unmarkBillPaid("u1", payment)).rejects.toThrow(/connection/);
    expect(ids("billPayments")).toEqual(["p1"]);
  });

  it("is corrected without touching the missing expense", async () => {
    await updateBillPayment(payment, { amount: 223 });
    expect(fs.table("billPayments").get("p1")).toMatchObject({ amount: 223 });
    expect(ids("transactions")).toEqual([]);
  });

  it("still takes an expense that is there with it", async () => {
    put("transactions", "t-gone", { userId: "u1", amount: 250, type: "expense" });
    await unmarkBillPaid("u1", payment);
    expect(ids("billPayments")).toEqual([]);
    expect(ids("transactions")).toEqual([]);
    expect(noted.deleted.slice(-2)).toEqual([
      ["u1", "transactions", ["t-gone"]],
      ["u1", "billPayments", ["p1"]],
    ]);
  });
});

// ─── Many periods paid at once ───────────────────────────────────────────────

describe("a bill paid for many periods at once", () => {
  const rent = { id: "b1", name: "Rent", categoryId: "home" };
  const covered = [
    { id: "p-jan", periodKey: "2027-01" },
    { id: "p-feb", periodKey: "2027-02" },
  ];
  const pay = () => markBillCleared("u1", rent, "2027-03", covered, day(10), 1500, { paymentId: "pay", transactionId: "tx" }, "alpha", undefined, true);
  const written = () => fs.batches[fs.batches.length - 1].map(([kind, r]) => `${kind} ${r.col}/${r.id}`).sort();
  beforeEach(() => {
    fs.rules.strictDeletes = true;
  });

  it("is one batch: one expense of the whole amount on the card and day given, and a row per period", async () => {
    await pay();
    expect(fs.batches).toHaveLength(1);
    expect(ids("transactions")).toEqual(["tx"]);
    expect(fs.table("transactions").get("tx")).toMatchObject({ amount: 1500, type: "expense", date: day(10), accountId: "alpha", billId: "b1", categoryId: "home" });
    expect(fs.table("billPayments").get("pay")).toMatchObject({ periodKey: "2027-03", amount: 1500, transactionId: "tx", covers: ["p-jan", "p-feb"], together: true });
    for (const c of covered) expect(fs.table("billPayments").get(c.id)).toMatchObject({ periodKey: c.periodKey, amount: 0, coveredBy: "pay", together: true });
    // The other way: the rows hold the expense once — 0 + 0 + 1.500 — and one of them alone names it.
    const rows = [...fs.table("billPayments").values()];
    expect(rows.reduce((sum, p) => sum + (p.amount as number), 0)).toBe(1500);
    expect(rows.filter((p) => p.transactionId)).toHaveLength(1);
  });

  it("a clearing carries no such mark", async () => {
    await markBillCleared("u1", rent, "2027-03", covered, day(10), 1500, { paymentId: "pay", transactionId: "tx" });
    for (const p of fs.table("billPayments").values()) expect(p).not.toHaveProperty("together");
  });

  it("corrected, only the payment and its expense are written", async () => {
    await pay();
    await updateBillPayment({ id: "pay", transactionId: "tx" }, { amount: 1400 });
    expect(written()).toEqual(["update billPayments/pay", "update transactions/tx"]);
  });

  it("undone, everything goes — and a row another device already deleted is not named", async () => {
    await pay();
    fs.table("billPayments").delete("p-jan");
    await unmarkBillPaid("u1", { id: "pay", transactionId: "tx", covers: ["p-jan", "p-feb"] });
    expect(written()).toEqual(["delete billPayments/p-feb", "delete billPayments/pay", "delete transactions/tx"]);
    expect([ids("billPayments"), ids("transactions")]).toEqual([[], []]);
  });

  it("its expense deleted from the Transactions, every period goes with it", async () => {
    await pay();
    await deleteTransaction("u1", "tx", { userId: "u1", paymentId: "pay" });
    expect([ids("billPayments"), ids("transactions")]).toEqual([[], []]);
  });
});

// ─── A debt's money ───────────────────────────────────────────────────────────

describe("syncDebtCash", () => {
  const record = (id: string, amount: number) => ({ id, type: "income", amount, categoryId: "", date: day(10), description: "Maria", debtId: "d1", debtPart: "principal" }) as unknown as DebtCashRecord;

  it("deletes only the records that exist, so the rules do not refuse the whole write", async () => {
    fs.rules.strictDeletes = true;
    put("transactions", "debtpay_p1", { userId: "u1", amount: 150, type: "income" });
    // p2 is new; neither repayment carries interest, so no debtint_ was ever written.
    await syncDebtCash("u1", [record("debtpay_p2", 100)], ["debtpay_p1", "debtint_p1", "debtint_p2"], ["debtpay_p1"]);

    expect(ids("transactions")).toEqual(["debtpay_p2"]);
    expect(fs.table("transactions").get("debtpay_p2")).toMatchObject({ userId: "u1", amount: 100 });
    expect(fs.batches.flat().filter(([kind]) => kind === "delete").map(([, r]) => r.id)).toEqual(["debtpay_p1"]);
    expect(noted.deleted.at(-1)).toEqual(["u1", "transactions", ["debtpay_p1"]]);
  });

  it("a delete refused because its record is gone never sends the amounts a second time", async () => {
    fs.rules.strictDeletes = true;
    put("transactions", "debtpay_p1", { userId: "u1", amount: 150, type: "income" });
    await syncDebtCash("u1", [record("debtpay_p2", 100)], ["debtpay_p1", "debtint_p1"], ["debtpay_p1", "debtint_p1"]);

    expect(ids("transactions")).toEqual(["debtpay_p2"]);
    expect(fs.batches.flat().filter(([kind]) => kind === "set").map(([, r]) => r.id)).toEqual(["debtpay_p2"]);
  });

  it("writes the new money even when nothing it might replace exists", async () => {
    fs.rules.strictDeletes = true;
    await syncDebtCash("u1", [record("debtpay_p9", 100)], ["debtint_p9"], []);
    expect(ids("transactions")).toEqual(["debtpay_p9"]);
  });

  it("not told which exist (the list has not loaded), finds out: the money is written, and only what is there is deleted", async () => {
    fs.rules.strictDeletes = true;
    put("transactions", "debtpay_p1", { userId: "u1", amount: 150, type: "income" });
    await syncDebtCash("u1", [record("debtpay_p2", 100)], ["debtpay_p1", "debtint_p1", "debtint_p2"]);

    expect(ids("transactions")).toEqual(["debtpay_p2"]);
    expect(noted.deleted.at(-1)).toEqual(["u1", "transactions", ["debtpay_p1"]]);
  });

  it("never deletes an id it was told exists but was not asked to remove", async () => {
    put("transactions", "t-coffee", { userId: "u1", amount: 3 });
    await syncDebtCash("u1", [], ["debtint_p1"], ["t-coffee"]);
    expect(ids("transactions")).toEqual(["t-coffee"]);
    expect(fs.batches).toHaveLength(0);
  });
});

describe("deleting a debt whose repayment another device already deleted", () => {
  beforeEach(() => {
    fs.rules.strictDeletes = true;
    noted.deleted.length = 0;
    put("debts", "d1", { userId: "u1", person: "Maria", amount: 300 });
    put("debtPayments", "r1", { userId: "u1", debtId: "d1", amount: 50 });
    put("debtPayments", "r-other", { userId: "u1", debtId: "d2", amount: 9 });
  });

  it("the debt and what is left of it go; the missing repayment is not named", async () => {
    await deleteDebt("u1", "d1");

    expect(ids("debts")).toEqual([]);
    expect(ids("debtPayments")).toEqual(["r-other"]);
    expect(fs.batches).toHaveLength(1);
    expect(noted.deleted).toEqual([["u1", "debtPayments", ["r1"]], ["u1", "debts", ["d1"]]]);
  });

  it("its money goes with it, but for a record kept on purpose", async () => {
    put("transactions", "debt_d1", { userId: "u1", debtId: "d1", debtPart: "loan", amount: 300, type: "income" });
    put("transactions", "debtpay_r1", { userId: "u1", debtId: "d1", debtPaymentId: "r1", debtPart: "principal", amount: 50, type: "expense" });
    put("transactions", "debtpay_kept", { userId: "u1", debtId: "d1", debtPaymentId: "kept", debtPart: "principal", amount: 20, type: "expense", debtKept: true });
    expect(await deleteDebt("u1", "d1")).toEqual({ transactionIds: ["debt_d1", "debtpay_r1"], contributionId: undefined });
    expect(ids("transactions")).toEqual(["debtpay_kept"]);
    expect(fs.batches).toHaveLength(1);
  });

  it("the same for one that paid part of a goal, its deposit and expense with it", async () => {
    put("investmentContributions", "c1", { userId: "u1", debtId: "d1", amount: 300 });
    put("transactions", "e1", { userId: "u1", amount: 300, type: "expense" });

    await deleteDebt("u1", "d1", { contributionId: "c1", expenseId: "e1" });

    expect(ids("debts")).toEqual([]);
    expect(ids("debtPayments")).toEqual(["r-other"]);
    expect(ids("investmentContributions")).toEqual([]);
    expect(ids("transactions")).toEqual([]);
    expect(fs.batches).toHaveLength(1);
    expect(noted.deleted).toContainEqual(["u1", "debtPayments", ["r1"]]);
  });
});

describe("clearing debts and closings", () => {
  const mine = (col: string, id: string, data: Data = {}) => put(col, id, { userId: "u1", ...data });
  const row = (id: string) => fs.table("transactions").get(id);
  /** What each card holds: every record in or out of it, added up by hand. */
  const cards = () => {
    const sum: Record<string, number> = {};
    for (const tx of fs.table("transactions").values()) if (tx.userId === "u1") sum[String(tx.accountId)] = (sum[String(tx.accountId)] ?? 0) + (tx.type === "income" ? 1 : -1) * Number(tx.amount);
    return sum;
  };
  const DAY = new Date(2026, 10, 3);

  beforeEach(() => {
    fs.rules.strictDeletes = true;
    mine("transactions", "coffee", { type: "expense", amount: 4, accountId: "eb" });
    // Lent by Nikos on a card, 30 given back.
    mine("debts", "d1", { person: "Nikos", amount: 100, accountId: "eb" });
    mine("debtPayments", "p1", { debtId: "d1", amount: 30, accountId: "eb" });
    mine("transactions", "debt_d1", { type: "income", amount: 100, accountId: "eb", debtId: "d1", debtPart: "loan" });
    mine("transactions", "debtpay_p1", { type: "expense", amount: 30, accountId: "eb", debtId: "d1", debtPart: "principal" });
    // Kept earlier, when its debt was deleted from «Αρχείο».
    mine("transactions", "debt_old", { type: "income", amount: 7, accountId: "eb", debtId: "old", debtKept: true });
    // Maria paid 50 of the goal «Sifnos»: her deposit, the debt, its money in and the hotel out. An older one names no expense.
    mine("investmentGoals", "g1", { name: "Sifnos" });
    for (const [n, named] of [["2", true], ["3", false]] as const) {
      mine("debts", `d${n}`, { person: "Maria", amount: 50, date: DAY, forGoalId: "g1", accountId: "", ...(named ? { coveredExpenseId: `hotel${n}` } : {}) });
      mine("transactions", `debt_d${n}`, { type: "income", amount: 50, accountId: "", debtId: `d${n}`, debtPart: "loan" });
      mine("transactions", `hotel${n}`, { type: "expense", amount: 50, accountId: "", date: DAY, description: "Sifnos" });
      mine("investmentContributions", `c${n}`, { goalId: "g1", debtId: `d${n}`, coveredBy: "Maria", amount: 50 });
    }
    mine("businessEntries", "e1", { businessId: "b1", linkedTransactionId: "profit" });
    mine("transactions", "profit", { type: "income", amount: 320, accountId: "eb", categoryId: "business", businessEntryId: "e1", businessId: "b1" });
    // Another person's.
    put("debts", "theirs", { userId: "u2" });
    put("transactions", "debt_theirs", { userId: "u2", debtId: "theirs", debtPart: "loan" });
  });

  it("without the transactions: no card moves, and what the debts moved is an ordinary record", async () => {
    const before = cards();
    // 100 − 30 + 7 + 320 − 4 on the one, 50 − 50 twice on the other.
    expect(before).toEqual({ eb: 393, "": 0 });
    // d1, d2, d3 and p1.
    expect(await resetUserData("u1", { debts: true })).toBe(4);
    expect(ids("debts")).toEqual(["theirs"]);
    expect(ids("debtPayments")).toEqual([]);
    expect(cards()).toEqual(before);
    for (const id of ["debt_d1", "debtpay_p1", "debt_d2", "debt_d3"]) expect(recordLock(row(id) as unknown as Transaction, new Map())).toBeUndefined();
    expect(row("debt_theirs")).not.toHaveProperty("debtKept");
    // The goal keeps the deposit and who paid it, tied to no debt.
    expect(fs.table("investmentContributions").get("c2")).toMatchObject({ amount: 50, coveredBy: "Maria" });
    expect(fs.table("investmentContributions").get("c2")).not.toHaveProperty("debtId");
    // The closing is not touched.
    expect(row("profit")).toMatchObject({ businessEntryId: "e1" });
  });

  it("the Debts page finds nothing to put right afterwards", async () => {
    await resetUserData("u1", { debts: true });
    const rows = [...fs.table("transactions")].map(([id, d]) => ({ ...d, id }) as unknown as Transaction).filter((tx) => tx.userId === "u1");
    expect(debtCashDrift([], rows)).toEqual({ records: [], remove: [] });
  });

  it("only the transactions: what a debt or a closing wrote stays with it, the expense a friend paid too", async () => {
    // The coffee, and the money kept from the debt that is gone.
    expect(await resetUserData("u1", { transactions: true })).toBe(2);
    expect(ids("transactions")).toEqual(["debt_d1", "debt_d2", "debt_d3", "debt_theirs", "debtpay_p1", "hotel2", "hotel3", "profit"].sort());
    expect(cards()).toEqual({ eb: 390, "": 0 });
    expect(row("debt_d1")).not.toHaveProperty("debtKept");
  });

  it("only the closings: the profit stays on its card, tied to nothing; the debts are not touched", async () => {
    const before = cards();
    expect(await resetUserData("u1", { business: true })).toBe(1);
    expect(ids("businessEntries")).toEqual([]);
    expect(cards()).toEqual(before);
    expect(row("profit")).toMatchObject({ amount: 320, categoryId: "business" });
    expect(row("profit")).not.toHaveProperty("businessEntryId");
    expect(row("profit")).not.toHaveProperty("businessId");
    expect(ids("debts")).toEqual(["d1", "d2", "d3", "theirs"]);
  });

  it("everything: nothing of theirs is left, and another person's is", async () => {
    await resetUserData("u1", { transactions: true, goals: true, debts: true, business: true });
    for (const col of ["transactions", "debts", "debtPayments", "businessEntries", "investmentGoals", "investmentContributions"]) expect([...fs.table(col).values()].filter((d) => d.userId === "u1")).toEqual([]);
    expect(ids("debts")).toEqual(["theirs"]);
  });

  it("untied before anything goes: stopped after the first batch, no debt is gone with its money still tied", async () => {
    for (let i = 0; i < 460; i++) {
      mine("debtPayments", `x${i}`, { debtId: "d1", amount: 1, accountId: "eb" });
      mine("transactions", `debtpay_x${i}`, { type: "expense", amount: 1, accountId: "eb", debtId: "d1", debtPart: "principal" });
    }
    const push = fs.batches.push.bind(fs.batches);
    vi.spyOn(fs.batches, "push").mockImplementationOnce((...sent) => (fs.table("debtPayments").delete("p1"), push(...sent)));
    await expect(resetUserData("u1", { debts: true })).rejects.toThrow(/PERMISSION_DENIED/);
    expect(ids("debts")).toEqual(["d1", "d2", "d3", "theirs"]);
  });

  it("with no rules in the console for the closings, the rest is still cleared", async () => {
    fs.rules.deniedCollections.add("businessEntries");
    expect(await resetUserData("u1", { debts: true, business: true })).toBe(4);
    fs.rules.deniedCollections.add("debts");
    await expect(resetUserData("u1", { debts: true })).rejects.toThrow(/PERMISSION_DENIED/);
  });
});

describe("clearing the budgets", () => {
  const GROCERIES = { id: "a", label: "Groceries", amount: 300, kind: "expense", categoryIds: ["food"] };
  const FUN = { id: "b", label: "Fun", amount: 80, kind: "expense", categoryIds: ["fun", "out"] };
  const PARKING = { id: "c", label: "Parking", amount: 40, kind: "expense" };
  const NO_CATEGORY = { id: "d", label: "Cash", amount: 20, kind: "expense", categoryIds: [] };
  const lines = () => (fs.table("users").get("u1") as Record<string, unknown>)["workspace.planner-lines"];
  const plan = (stored: unknown[]) => put("users", "u1", { workspace: { "planner-lines": stored, "planner-opening": "900" } });

  it("takes the limits out of the planner's lines, and nothing else of the plan", async () => {
    plan([GROCERIES, PARKING, FUN, NO_CATEGORY]);
    put("budgets", "old", { userId: "u1" });
    expect(await resetUserData("u1", { budgets: true })).toBe(3);
    expect(lines()).toEqual([PARKING, NO_CATEGORY]);
    expect(ids("budgets")).toEqual([]);
    expect(fs.table("users").get("u1")).toMatchObject({ workspace: { "planner-opening": "900" } });
  });

  it("with nothing but limits, an empty list is written: a missing one would come back from a device", async () => {
    plan([GROCERIES, FUN]);
    expect(await resetUserData("u1", { budgets: true })).toBe(2);
    expect(lines()).toEqual([]);
  });

  it("not chosen, or with no limits: the plan is not written", async () => {
    plan([GROCERIES]);
    await resetUserData("u1", { transactions: true, bills: true, goals: true, categories: true });
    expect(lines()).toBeUndefined();
    plan([PARKING]);
    expect(await resetUserData("u1", { budgets: true })).toBe(0);
    expect(lines()).toBeUndefined();
  });
});

describe("resetUserData", () => {
  beforeEach(() => {
    noted.resets.length = 0;
    for (let i = 0; i < 600; i++) put("transactions", `t${i}`, { userId: "u1", amount: 1 });
    put("transactions", "t-theirs", { userId: "u2", amount: 1 });
  });

  it("tells every device before the first batch and after the last", async () => {
    expect(await resetUserData("u1", { transactions: true })).toBe(600);
    expect(ids("transactions")).toEqual(["t-theirs"]);
    // Stopped anywhere between (refused, or the app closed), what did go is not shown for another week.
    expect(noted.resets).toEqual([0, 2]);
  });

  it("refused half-way, every device has still been told to read its lists again", async () => {
    fs.rules.strictDeletes = true;
    const push = fs.batches.push.bind(fs.batches);
    // Another device deletes one of the rest while the first batch goes.
    vi.spyOn(fs.batches, "push").mockImplementationOnce((...sent) => (fs.table("transactions").delete("t599"), push(...sent)));

    await expect(resetUserData("u1", { transactions: true })).rejects.toThrow(/PERMISSION_DENIED/);

    expect(ids("transactions")).toHaveLength(150);
    expect(noted.resets).toEqual([0]);
  });
});

// Production can hold an orphan half of a transfer. The Transactions page deletes the pair through `deleteTransfer` only when
// both halves are there, and an orphan through the single-record delete.

describe("deleting what is left of a transfer", () => {
  beforeEach(() => {
    fs.rules.strictDeletes = true;
  });
  afterEach(() => {
    fs.rules.strictDeletes = false;
  });

  it("refuses the pair's batch when one half is already gone — the orphan would stay for good", async () => {
    put("transactions", "xfer_t1_out", { userId: "u1", amount: 50, type: "expense", transferId: "t1", transferPart: "out" });
    await expect(deleteTransfer("u1", "t1")).rejects.toMatchObject({ code: "permission-denied" });
    expect(ids("transactions")).toContain("xfer_t1_out");
  });

  it("removes the orphan through the single-record delete", async () => {
    put("transactions", "xfer_t1_out", { userId: "u1", amount: 50, type: "expense", transferId: "t1", transferPart: "out" });
    await deleteTransaction("u1", "xfer_t1_out");
    expect(ids("transactions")).not.toContain("xfer_t1_out");
  });

  it("still deletes a whole pair as one batch", async () => {
    put("transactions", "xfer_t2_out", { userId: "u1", amount: 50, type: "expense", transferId: "t2", transferPart: "out" });
    put("transactions", "xfer_t2_in", { userId: "u1", amount: 50, type: "income", transferId: "t2", transferPart: "in" });
    await deleteTransfer("u1", "t2");
    expect(ids("transactions").filter((id) => id.startsWith("xfer_t2"))).toEqual([]);
  });
});

// A goal someone paid for, deleted with its loans, each answered: still owed (stays) or owed no more (erased with the goal).
// Every case runs under the live rules' strict deletes: a batch that names a missing document fails whole.
//
// The trip (June 2026). Eurobank (main) 1.000 and Revolut 500, read on the 1st at noon. 200 of the user's own set aside in
// Revolut on the 2nd. Then, as the app writes them (`createCoveredFunding` + the debt's cash, `debtCashRecords`):
//   n1  Nikos    300  on the 3rd   — answered «still owed»
//   m1  Maria    250  on the 4th   — refunded by the hotel: «owed no more»
//   n2  Nikos    100  on the 5th   — typed twice by mistake: «owed no more»
//   g1  Giorgos  150  on the 6th   — 50 paid back from Revolut on the 8th: stays, not asked
//   l1  Eleni     80  on the 7th   — deleted from «Χρέη» before the goal; the dialog's
//                                    stale list still names it «owed no more»
// and a 3 € coffee on Eurobank on the 9th.

describe("a goal someone paid for, deleted with its loans (2+ loans)", () => {
  const ACCOUNTS: MoneyAccount[] = [
    { id: "eb", name: "Eurobank", kind: "bank", main: true },
    { id: "rev", name: "Revolut", kind: "bank" },
  ];
  const CHECK_IN: BalanceCheckIn = { id: "ci", at: new Date(2026, 5, 1, 12).toISOString(), amounts: { eb: 1000, rev: 500 } };
  const round2 = (n: number) => Math.round(n * 100) / 100;

  const debtsNow = () => {
    const payments = rows<DebtPayment>("debtPayments");
    return rows<Debt>("debts").map((d) => computeDebtStatus(d, payments));
  };
  /** The debt's money, written as `useDebtRefresh().sync` writes it. */
  const writeCash = async (debtId: string) => {
    const debt = debtsNow().find((d) => d.id === debtId)!;
    const { records, remove } = debtCashRecords(debt);
    await syncDebtCash("u1", records, remove, remove.filter((id) => fs.table("transactions").has(id)));
  };
  const fund = async (debtId: string, who: string, amount: number, d: number, cash = true) => {
    const vars = coveredFundingVars({ goal: { id: "trip", name: "Trip" }, who, amount, date: day(d), categoryId: "travel", notes: "", expenseNotes: "" });
    await createCoveredFunding("u1", { contributionId: `c-${debtId}`, debtId, expenseId: `e-${debtId}` }, vars);
    if (cash) await writeCash(debtId);
  };

  async function seedTrip() {
    put("investmentGoals", "trip", { userId: "u1", name: "Trip", goalType: "targeted", isActive: true, isCompleted: false, createdAt: day(1) });
    contribute("trip", "own", 200, "deposit", day(2), true);
    fs.table("transactions").get("t-own")!.accountId = "rev";
    await fund("n1", "Nikos", 300, 3);
    await fund("m1", "Maria", 250, 4);
    await fund("n2", "Nikos", 100, 5);
    await fund("g1", "Giorgos", 150, 6);
    await fund("l1", "Eleni", 80, 7);
    put("debtPayments", "p-g1", { userId: "u1", debtId: "g1", amount: 50, date: day(8), accountId: "rev" });
    await writeCash("g1");
    put("transactions", "t-coffee", { userId: "u1", amount: 3, type: "expense", categoryId: "food", date: day(9), description: "Coffee", accountId: "eb" });
    // Eleni's, deleted from «Χρέη» as that page does: debt, deposit, expense and its cash.
    await deleteDebt("u1", "l1", { contributionId: "c-l1", expenseId: "e-l1" });
    fs.batches.length = 0;
    noted.deleted.length = 0;
    fs.rules.strictDeletes = true;
  }

  /** Every figure the screens show, from the app's own functions. */
  function figures() {
    const txs = rows<Transaction>("transactions").filter((t) => t.userId === "u1");
    const latest = readCheckIns([CHECK_IN], ACCOUNTS, txs).at(-1)!;
    const byAccount = expectedByAccount(ACCOUNTS, latest, txs);
    const held = goalHeldTotal(txs);
    const goal = rows<InvestmentGoal>("investmentGoals").find((g) => g.id === "trip");
    const stats = goal ? computeGoalStats(goal, rows<InvestmentContribution>("investmentContributions").filter((c) => c.goalId === "trip")) : undefined;
    return {
      byAccount,
      spendable: round2(byAccount.eb + byAccount.rev - held),
      held,
      // «Χρωστάς» on «Χρέη & δάνεια»: what is still owed, person by person.
      owe: round2(debtsByPerson(debtsNow()).reduce((sum, p) => sum + p.owedByMe, 0)),
      covered: stats?.totalCovered ?? 0,
      saved: stats?.totalSaved ?? 0,
      spending: calculateMetrics(txs).totalExpenses,
    };
  }

  /** Nothing left pointing at nothing. */
  function orphans() {
    const debts = new Set(ids("debts"));
    const goals = new Set(ids("investmentGoals"));
    const txs = new Set(ids("transactions"));
    return [
      ...rows<InvestmentContribution>("investmentContributions").filter((c) => !goals.has(c.goalId)).map((c) => `contribution ${c.id} without its goal`),
      ...rows<Transaction>("transactions").filter((t) => t.debtId && !debts.has(t.debtId)).map((t) => `cash ${t.id} without its debt`),
      ...rows<DebtPayment>("debtPayments").filter((p) => !debts.has(p.debtId)).map((p) => `repayment ${p.id} without its debt`),
      ...rows<Debt>("debts").filter((d) => d.coveredExpenseId && !txs.has(d.coveredExpenseId)).map((d) => `debt ${d.id} without its expense`),
    ];
  }

  /** Spending of the trip's own deposit alone, as the Overview counts it (deposits gross). */
  const depositSpending = () => calculateMetrics(rows<Transaction>("transactions").filter((t) => t.id === "t-own")).totalExpenses;

  const ERASE: CoveredErase[] = [
    { debtId: "m1", expenseId: "e-m1" },
    { debtId: "n2", expenseId: "e-n2" },
    { debtId: "l1", expenseId: "e-l1" },
  ];

  it("before: the figures by hand", async () => {
    await seedTrip();
    const f = figures();
    // Eurobank: 1.000 + the four loans' records (300 + 250 + 100 + 150 = 800) − their four expenses (800) − coffee 3 = 997.
    // Revolut: 500 − 50 back to Giorgos = 450. The 200 set aside stays in Revolut (goal money stays in the banks).
    expect(f.byAccount).toEqual({ eb: 997, rev: 450 });
    expect(f.held).toBe(200);
    expect(f.spendable).toBe(997 + 450 - 200);
    // Owed: Nikos 300 + 100, Maria 250, Giorgos 150 − 50 = 750.
    expect(f.owe).toBe(750);
    // The goal: 200 his + 800 paid by others; Eleni's 80 went with her debt.
    expect(f.covered).toBe(800);
    expect(f.saved).toBe(1000);
    expect(orphans()).toEqual([]);
  });

  it("dropped — n1 kept, m1 and n2 erased, g1 repaid, l1 already gone: one batch of only what exists, every figure right", async () => {
    await seedTrip();
    const before = figures();
    const deposit = depositSpending();

    const gone = await deleteInvestmentGoal("u1", "trip", ERASE);

    // One batch, and nothing of Eleni's named in it — her debt, expense and cash were already gone.
    expect(fs.batches).toHaveLength(1);
    expect(fs.batches[0].map(([, r]) => `${r.col}/${r.id}`).sort()).toEqual(
      [
        "debts/m1",
        "debts/n2",
        "transactions/e-m1",
        "transactions/e-n2",
        "transactions/debt_m1",
        "transactions/debt_n2",
        "transactions/t-own",
        "investmentContributions/c-own",
        "investmentContributions/c-n1",
        "investmentContributions/c-m1",
        "investmentContributions/c-n2",
        "investmentContributions/c-g1",
        "investmentGoals/trip",
      ].sort(),
    );
    expect(gone.debtIds.sort()).toEqual(["m1", "n2"]);

    // What stays: Nikos' first loan and Giorgos', each whole — debt, expense, loan record (and Giorgos' repayment).
    expect(ids("debts")).toEqual(["g1", "n1"]);
    expect(ids("debtPayments")).toEqual(["p-g1"]);
    expect(ids("transactions")).toEqual(["debt_g1", "debt_n1", "debtpay_p-g1", "e-g1", "e-n1", "t-coffee"]);
    expect(ids("investmentContributions")).toEqual([]);
    expect(orphans()).toEqual([]);

    const after = figures();
    // No card moves: each erased expense went with the loan record beside it (−250 +250, −100 +100).
    expect(after.byAccount).toEqual(before.byAccount);
    // His own 200 is free again: 1.247 → 1.447.
    expect(after.held).toBe(0);
    expect(after.spendable).toBe(round2(before.spendable + 200));
    // Owed: 750 − Maria 250 − Nikos' second 100 = 400 (Nikos 300 + Giorgos 100).
    expect(after.owe).toBe(400);
    expect(debtsByPerson(debtsNow()).map((p) => [p.person, p.owedByMe])).toEqual(
      expect.arrayContaining([
        ["Nikos", 300],
        ["Giorgos", 100],
      ]),
    );
    // Spending: the two erased expenses (350) and the deposit's own share are gone — nothing else.
    expect(after.spending).toBe(round2(before.spending - 350 - deposit));
    expect(after.covered).toBe(0);

    // Every deleted id is logged for the other devices, Eleni's not among them.
    const logged = Object.fromEntries(noted.deleted.map(([, name, list]) => [name, [...list].sort()]));
    expect(logged.debts).toEqual(["m1", "n2"]);
    expect(logged.transactions).toEqual(["debt_m1", "debt_n2", "e-m1", "e-n2", "t-own"]);
    expect(logged.investmentGoals).toEqual(["trip"]);
  });

  it("all still owed: nothing of the loans is touched — as before this change", async () => {
    await seedTrip();
    const before = figures();
    await deleteInvestmentGoal("u1", "trip");
    expect(ids("debts")).toEqual(["g1", "m1", "n1", "n2"]);
    const after = figures();
    expect(after.owe).toBe(before.owe);
    expect(after.byAccount).toEqual(before.byAccount);
    // Only the goal's own deposit and its mirror went.
    expect(after.spendable).toBe(round2(before.spendable + 200));
    expect(orphans()).toEqual([]);
  });

  it("a loan erased the moment after it was written — before its money was: names no record that is not there", async () => {
    put("investmentGoals", "trip", { userId: "u1", name: "Trip", goalType: "targeted", isActive: true, isCompleted: false, createdAt: day(1) });
    await fund("n1", "Nikos", 300, 3, false);
    fs.rules.strictDeletes = true;
    expect(fs.table("transactions").has("debt_n1")).toBe(false);

    await deleteInvestmentGoal("u1", "trip", [{ debtId: "n1", expenseId: "e-n1" }]);

    expect(ids("debts")).toEqual([]);
    expect(ids("transactions")).toEqual([]);
    expect(ids("investmentContributions")).toEqual([]);
  });

  it("the device's list never had the debt: read by id from the server, with its repayments", async () => {
    await seedTrip();
    const { debts, payments } = await getDebtsByIds("u1", ["n1", "g1", "l1"]);
    expect(debts.map((d) => d.id).sort()).toEqual(["g1", "n1"]);
    expect(payments.map((p) => p.id)).toEqual(["p-g1"]);
    // A second way: the loans the dialog builds from them — Nikos open at 300, Giorgos repaid with 100 left.
    const loans = goalLoans({ id: "trip", name: "Trip", covered: [{ person: "Nikos", amount: 300, debtIds: ["n1"] }, { person: "Giorgos", amount: 150, debtIds: ["g1"] }] }, debts.map((d) => computeDebtStatus(d, payments)), rows<Transaction>("transactions"));
    expect(loans.map((l) => [l.debtId, l.state, l.remaining, l.expenseId])).toEqual([
      ["n1", "open", 300, "e-n1"],
      ["g1", "repaid", 100, "e-g1"],
    ]);
  });

  it("refuses to erase a loan repaid since the dialog read it — nothing written, a card's money never undone", async () => {
    await seedTrip();
    put("debtPayments", "p-m1", { userId: "u1", debtId: "m1", amount: 20, date: day(9), accountId: "eb" });
    await writeCash("m1");
    fs.batches.length = 0;
    const before = figures();

    await expect(deleteInvestmentGoal("u1", "trip", ERASE)).rejects.toBeInstanceOf(CoveredRepaidError);

    expect(fs.batches).toHaveLength(0);
    expect(ids("investmentGoals")).toEqual(["trip"]);
    expect(figures()).toEqual(before);
  });

  it("refuses a debt of another goal named by mistake — nothing written", async () => {
    await seedTrip();
    put("debts", "x1", { userId: "u1", person: "Kostas", direction: "owed_by_me", amount: 40, date: day(3), forGoalId: "other", accountId: "" });
    await expect(deleteInvestmentGoal("u1", "trip", [{ debtId: "x1" }])).rejects.toThrow(/not a loan of goal/);
    expect(fs.batches).toHaveLength(0);
    expect(ids("debts")).toContain("x1");
  });

  it("past 450 writes: each loan's records stay in one batch, the goal last", async () => {
    await seedTrip();
    for (let i = 0; i < 448; i++) contribute("trip", `x${i}`, 1, "deposit", day(2), true);
    fs.batches.length = 0;

    await deleteInvestmentGoal("u1", "trip", ERASE);

    expect(fs.batches.length).toBeGreaterThan(1);
    for (const batch of fs.batches) expect(batch.length).toBeLessThanOrEqual(450);
    const batchOf = (id: string) => fs.batches.findIndex((b) => b.some(([, r]) => r.id === id));
    expect(batchOf("e-m1")).toBe(batchOf("debt_m1"));
    expect(batchOf("debt_m1")).toBe(batchOf("m1"));
    expect(batchOf("e-n2")).toBe(batchOf("n2"));
    expect(fs.batches.at(-1)!.at(-1)![1]).toEqual({ kind: "doc", col: "investmentGoals", id: "trip" });
    expect(ids("debts")).toEqual(["g1", "n1"]);
    expect(orphans()).toEqual([]);
  });

  it("from the screen (useDeleteGoal): the lists on the device lose exactly what went", async () => {
    await seedTrip();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    client.setQueryData(investmentKeys.goals("u1"), rows<InvestmentGoal>("investmentGoals"));
    client.setQueryData(["transactions", "u1"], rows<Transaction>("transactions"));
    client.setQueryData(["debts", "u1"], debtsNow());
    const wrapper = ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client }, children);
    const { result } = renderHook(() => useDeleteGoal(), { wrapper });

    await act(async () => {
      await result.current.mutateAsync({ goalId: "trip", erase: ERASE });
    });

    const listed = <T extends { id: string }>(key: readonly unknown[]) => (client.getQueryData<T[]>(key) ?? []).map((r) => r.id).sort();
    expect(listed(["debts", "u1"])).toEqual(ids("debts"));
    expect(listed(["transactions", "u1"])).toEqual(ids("transactions"));
    expect(listed(investmentKeys.goals("u1"))).toEqual([]);
  });
});

describe("deleteClosedDebts — the debts go, their money stays", () => {
  /** Each card's balance from the records on the server: income in, expense out ("" = the main account). */
  const balances = () => {
    const by = new Map<string, number>();
    for (const tx of rows<Transaction>("transactions")) {
      const key = tx.accountId ?? "";
      by.set(key, Math.round(((by.get(key) ?? 0) + (tx.type === "income" ? 1 : -1) * tx.amount) * 100) / 100);
    }
    return Object.fromEntries([...by.entries()].sort());
  };
  const debt = (id: string, extra: Data = {}) => put("debts", id, { userId: "u1", person: "Nikos", direction: "owed_by_me", amount: 100, date: day(1), ...extra });
  const repay = (id: string, debtId: string, amount: number) => put("debtPayments", id, { userId: "u1", debtId, amount, date: day(2) });
  const cash = (id: string, debtId: string, type: "income" | "expense", amount: number, accountId: string, debtPart = "principal") => put("transactions", id, { userId: "u1", debtId, debtPart, type, amount, accountId, date: day(2) });

  /** Five closed debts; three are picked. a, b: Piraeus; c: a friend paid part of a goal; d, e: left alone. */
  function seedFive() {
    for (const id of ["a", "b", "d", "e"]) debt(id);
    debt("c", { forGoalId: "g1", coveredExpenseId: "exp-c", accountId: "" });
    // a: borrowed 100 into Piraeus, paid back 60 + 40 from Piraeus.
    cash("debt_a", "a", "income", 100, "piraeus", "loan");
    repay("pa1", "a", 60);
    repay("pa2", "a", 40);
    cash("debtpay_pa1", "a", "expense", 60, "piraeus");
    cash("debtpay_pa2", "a", "expense", 40, "piraeus");
    // b: paid back 100 in cash, no loan record (the money never went through a card).
    repay("pb1", "b", 100);
    cash("debtpay_pb1", "b", "expense", 100, "cash");
    // c: a friend paid 100 of goal g1 — the expense and the loan record cancel on the main account.
    put("transactions", "exp-c", { userId: "u1", type: "expense", amount: 100, accountId: "", date: day(1), categoryId: "food" });
    cash("debt_c", "c", "income", 100, "", "loan");
    repay("pc1", "c", 100);
    cash("debtpay_pc1", "c", "expense", 100, "piraeus");
    put("investmentContributions", "dep-c", { userId: "u1", goalId: "g1", debtId: "c", coveredBy: "Nikos", amount: 100, contributionType: "deposit", date: day(1) });
    // d, e: not picked.
    repay("pd1", "d", 100);
    cash("debtpay_pd1", "d", "expense", 100, "piraeus");
    repay("pe1", "e", 100);
    put("transactions", "food", { userId: "u1", type: "expense", amount: 25, accountId: "piraeus", date: day(3), categoryId: "food" });
  }

  it("deletes 3 of 5 with their repayment records, and nothing of the other two", async () => {
    seedFive();
    fs.rules.strictDeletes = true; // production: a missing document fails the batch
    const done = await deleteClosedDebts("u1", ["a", "b", "c"]);
    expect(ids("debts")).toEqual(["d", "e"]);
    expect(ids("debtPayments")).toEqual(["pd1", "pe1"]);
    expect(done).toEqual({
      debtIds: ["a", "b", "c"],
      paymentIds: ["pa1", "pa2", "pb1", "pc1"],
      keptTransactionIds: ["debt_a", "debtpay_pa1", "debtpay_pa2", "debtpay_pb1", "debt_c", "debtpay_pc1"],
      unlinkedContributionIds: ["dep-c"],
      skipped: [],
    });
  });

  it("keeps every card's balance as it was — worked out by hand", async () => {
    seedFive();
    // Piraeus: +100 (a's loan) − 60 − 40 (a) − 100 (c repaid) − 100 (d) − 25 (food) = −225.
    // Cash: −100 (b). Main (""): −100 (c's expense) + 100 (c's loan record) = 0.
    const before = { "": 0, cash: -100, piraeus: -225 };
    expect(balances()).toEqual(before);
    await deleteClosedDebts("u1", ["a", "b", "c"]);
    expect(balances()).toEqual(before);
    // Not one transaction deleted: 6 kept of the debts, 1 of d, the goal's expense, the food.
    expect(ids("transactions")).toHaveLength(9);
  });

  it("marks the money kept, still a debt's (counted the same), and unlinks the friend's goal deposit", async () => {
    seedFive();
    await deleteClosedDebts("u1", ["a", "b", "c"]);
    const tx = (id: string) => fs.table("transactions").get(id)!;
    for (const id of ["debt_a", "debtpay_pa1", "debtpay_pa2", "debtpay_pb1", "debt_c", "debtpay_pc1"]) {
      expect(tx(id)).toMatchObject({ debtKept: true, updatedAt: "SERVER_TIME" });
      expect(tx(id).debtId).toBeDefined();
    }
    // d's money and the goal's expense untouched.
    expect(tx("debtpay_pd1").debtKept).toBeUndefined();
    expect(tx("exp-c")).toEqual({ userId: "u1", type: "expense", amount: 100, accountId: "", date: day(1), categoryId: "food" });
    // The deposit stays with the goal, its link to the debt taken off.
    expect(fs.table("investmentContributions").get("dep-c")).toMatchObject({ goalId: "g1", amount: 100, coveredBy: "Nikos" });
    expect(fs.table("investmentContributions").get("dep-c")).not.toHaveProperty("debtId");
  });

  it("tells the other devices once, of the debts and the repayments only", async () => {
    seedFive();
    noted.deleted.length = 0;
    await deleteClosedDebts("u1", ["a", "b", "c"]);
    expect(noted.deleted).toEqual([
      ["u1", "debtPayments", ["pa1", "pa2", "pb1", "pc1"]],
      ["u1", "debts", ["a", "b", "c"]],
    ]);
  });

  it("skips a debt deleted on another device meanwhile, naming nothing of it", async () => {
    seedFive();
    fs.table("debts").delete("b");
    fs.rules.strictDeletes = true;
    const done = await deleteClosedDebts("u1", ["a", "b"]);
    expect(done.skipped).toEqual(["b"]);
    expect(done.debtIds).toEqual(["a"]);
    // b's leftover repayment record is not named either (it is not ours to guess at).
    expect(ids("debtPayments")).toContain("pb1");
    expect(fs.batches.flat().some(([, r]) => r.id === "pb1" || r.id === "debtpay_pb1")).toBe(false);
  });

  it("keeps each debt's writes in one batch, ≤ 450 a batch", async () => {
    // Two debts of 300 repayments each: 301 + 301 writes cannot share a batch.
    for (const id of ["big1", "big2"]) {
      debt(id);
      for (let i = 0; i < 300; i++) repay(`${id}-p${i}`, id, 1);
    }
    await deleteClosedDebts("u1", ["big1", "big2"]);
    expect(fs.batches.map((b) => b.length)).toEqual([301, 301]);
    // Whose each write is: the debt itself, or a repayment named after it.
    for (const batch of fs.batches) expect(new Set(batch.map(([, r]) => (r.col === "debts" ? r.id : r.id.split("-p")[0])))).toEqual(new Set([batch.at(-1)![1].id]));
    expect(ids("debts")).toEqual([]);
    expect(ids("debtPayments")).toEqual([]);
  });

  it("sends a debt too big for one batch on its own, the debt itself last", async () => {
    debt("huge");
    for (let i = 0; i < 500; i++) repay(`huge-p${i}`, "huge", 1);
    await deleteClosedDebts("u1", ["huge"]);
    expect(fs.batches.map((b) => b.length)).toEqual([450, 51]);
    const last = fs.batches.at(-1)!;
    expect(last.at(-1)![1]).toMatchObject({ col: "debts", id: "huge" });
    expect(fs.batches[0].some(([, r]) => r.col === "debts")).toBe(false);
  });
});

// ─── What a goal paid ─────────────────────────────────────────────────────────

describe("a withdrawal and the expense it paid", () => {
  const spend = () =>
    createContributionWithTransaction(
      "u1",
      { goalId: "gL", amount: 1000, contributionType: "withdrawal", date: day(5) },
      { amount: 1000, type: "investment", categoryId: "", date: day(5), description: "Laptop", goalId: "gL", isGoalTransaction: true, isInvestmentTransaction: true, contributionType: "withdrawal", paidExpenseId: "e-laptop" },
      { contributionId: "c-out", transactionId: "t-out", expenseId: "e-laptop" },
      { amount: 1000, type: "expense", categoryId: "tech", date: day(5), description: "Shop", fromGoalId: "gL", fromGoalName: "Laptop", fromGoalAmount: 1000, goalPartId: "screen" },
    );
  const withdrawal = { id: "c-out", userId: "u1", goalId: "gL", amount: 1000, contributionType: "withdrawal", date: day(5) } as InvestmentContribution;
  const expense = () => fs.table("transactions").get("e-laptop") as unknown as Transaction | undefined;

  beforeEach(() => {
    put("investmentGoals", "gL", { userId: "u1", name: "Laptop", goalType: "targeted", createdAt: day(1) });
    fs.rules.strictDeletes = true;
  });

  it("are written in one batch, naming each other", async () => {
    await spend();
    expect(fs.batches).toHaveLength(1);
    expect(fs.table("transactions").get("t-out")).toMatchObject({ paidExpenseId: "e-laptop" });
    expect(expense()).toMatchObject({ userId: "u1", amount: 1000, fromGoalId: "gL", fromGoalAmount: 1000 });
  });

  it("the withdrawal deleted: the expense stays, paid by nobody but you", async () => {
    await spend();
    const result = await deleteContribution("u1", withdrawal);
    expect(result).toEqual({ transactionId: "t-out", expenseId: "e-laptop" });
    expect(ids("transactions")).toEqual(["e-laptop"]);
    expect(calculateMetrics([expense()!]).netIncome).toBe(-1000);
    // Nor for one of the goal's parts.
    expect(expense()!.goalPartId ?? null).toBeNull();
  });

  it("the goal deleted: the same, and no field still names it", async () => {
    await spend();
    await deleteInvestmentGoal("u1", "gL");
    expect(ids("transactions")).toEqual(["e-laptop"]);
    expect(expense()!.fromGoalId ?? null).toBeNull();
    expect(calculateMetrics([expense()!]).fromGoals).toBe(0);
  });

  it("the expense already gone: the rest still goes, nothing missing is named", async () => {
    await spend();
    await deleteTransaction("u1", "e-laptop");
    await deleteContribution("u1", withdrawal);
    expect(ids("transactions")).toEqual([]);
    expect(ids("investmentContributions")).toEqual([]);
  });
});

// ─── An expense a goal paid, corrected ───────────────────────────────────────
// By hand: 300 set aside on Eurobank and 200 on Revolut; a laptop of 250 paid on the 5th from Eurobank, all by the goal's 300 there.

describe("writeGoalMoney — an expense a goal paid, corrected", () => {
  const ACCOUNTS: MoneyAccount[] = [
    { id: "eb", name: "Eurobank", kind: "bank", main: true },
    { id: "rev", name: "Revolut", kind: "bank" },
  ];
  const CHECK_IN: BalanceCheckIn = { id: "ci", at: new Date(2026, 5, 1, 12).toISOString(), amounts: { eb: 1000, rev: 500 } };
  const GOAL = { id: "gL", userId: "u1", name: "Laptop", goalType: "targeted" } as InvestmentGoal;
  const list = () => ({ contributions: rows<InvestmentContribution>("investmentContributions"), transactions: rows<Transaction>("transactions") });
  let made = 0;
  const correction = (data: { amount: number; date?: Date; accountId?: string }, { contributions, transactions } = list()) => {
    const expense = transactions.find((t) => t.id === "laptop")!;
    const form = { type: "expense" as const, categoryId: "tech", description: "Shop", notes: null, accountId: expense.accountId, ...data };
    return goalExpenseEdit(computeGoalStats(GOAL, contributions), contributions, transactions, expense, form, { words: { spent: "spent", back: "back", fromGoal: "" }, newId: () => `made-${++made}` }).records;
  };
  /** [the goal's saved, its spent, set aside, Eurobank, Revolut, June's spending, of it the goal's]. */
  const figures = ({ contributions, transactions } = list()) => {
    const goal = computeGoalStats(GOAL, contributions);
    const cards = expectedByAccount(ACCOUNTS, readCheckIns([CHECK_IN], ACCOUNTS, transactions).at(-1)!, transactions);
    const june = calculateMetrics(transactions);
    return [goal.totalSaved, goal.spentSoFar ?? 0, goalHeldTotal(transactions), cards.eb, cards.rev, june.totalExpenses, june.fromGoals];
  };
  const write = (records: Parameters<typeof writeGoalMoney>[2]) => writeGoalMoney("u1", "gL", records);
  const added = (col: string) => ids(col).filter((id) => id.startsWith("made"));

  beforeEach(() => {
    made = 0;
    noted.deleted.length = 0;
    fs.rules.strictDeletes = true;
    put("investmentGoals", "gL", { userId: "u1", name: "Laptop", goalType: "targeted", createdAt: day(1) });
    const record = (id: string, amount: number, contributionType: "deposit" | "withdrawal", d: number, accountId: string, paidExpenseId?: string) => {
      const paid = paidExpenseId ? { paidExpenseId } : {};
      put("investmentContributions", `c-${id}`, { userId: "u1", goalId: "gL", amount, contributionType, date: day(d), accountId, ...paid });
      put("transactions", `t-${id}`, { userId: "u1", amount, type: "investment", categoryId: "", date: day(d), description: "Laptop", goalId: "gL", goalName: "Laptop", isGoalTransaction: true, isInvestmentTransaction: true, contributionType, accountId, ...paid });
    };
    record("eb", 300, "deposit", 2, "eb");
    record("rev", 200, "deposit", 3, "rev");
    record("out", 250, "withdrawal", 5, "eb", "laptop");
    put("transactions", "laptop", { userId: "u1", amount: 250, type: "expense", categoryId: "tech", date: day(5), description: "Shop", notes: "wrong", accountId: "eb", fromGoalId: "gL", fromGoalName: "Laptop", fromGoalAmount: 250, metadata: { fuelType: "x" } });
  });

  it("one batch: what is there changed in place, one more added, one too many deleted and told to the other devices", async () => {
    // 500 − 250; Eurobank 1.000 − 250.
    expect(figures()).toEqual([250, 250, 250, 750, 500, 250, 250]);

    // 420: Eurobank's 300 and 120 of Revolut's part. Revolut itself pays nothing.
    await write(correction({ amount: 420 }));
    expect(figures()).toEqual([80, 420, 80, 580, 500, 420, 420]);
    const [second] = added("investmentContributions");
    const [itsMirror] = added("transactions");
    expect(fs.batches.map((ops) => ops.map(([kind, r]) => `${kind} ${r.id}`).sort())).toEqual([[`set ${second}`, `set ${itsMirror}`, "update c-out", "update laptop", "update t-out"].sort()]);
    expect(noted.deleted).toEqual([]);
    // The note cleared and the fuel details went.
    expect(fs.table("transactions").get("laptop")).toEqual({ userId: "u1", amount: 420, type: "expense", categoryId: "tech", date: day(5), description: "Shop", accountId: "eb", fromGoalId: "gL", fromGoalName: "Laptop", fromGoalAmount: 420, updatedAt: "SERVER_TIME" });
    for (const col of ["transactions", "investmentContributions"]) for (const row of rows<Data>(col)) expect(Object.values(row)).not.toContain(null);

    // 90, on the 8th: one withdrawal is enough.
    await write(correction({ amount: 90, date: day(8) }));
    expect(figures()).toEqual([410, 90, 410, 910, 500, 90, 90]);
    expect(fs.batches).toHaveLength(2);
    expect(ids("investmentContributions")).toEqual(["c-eb", "c-out", "c-rev"]);
    expect(ids("transactions")).toEqual(["laptop", "t-eb", "t-out", "t-rev"]);
    expect(["laptop", "t-out"].map((id) => fs.table("transactions").get(id)!.date)).toEqual([day(8), day(8)]);
    expect(noted.deleted).toEqual([["u1", "investmentContributions", [second]], ["u1", "transactions", [itsMirror]]]);
  });

  it("offline: a change in place is written, one that deletes is refused whole", async () => {
    await write(correction({ amount: 420 }));
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    await expect(write(correction({ amount: 90 }))).rejects.toThrow(/connection/);
    expect(figures()).toEqual([80, 420, 80, 580, 500, 420, 420]);
    // 400: both withdrawals still needed.
    await write(correction({ amount: 400 }));
    expect(figures()).toEqual([100, 400, 100, 600, 500, 400, 400]);
  });

  it("deleted meanwhile on another device: nothing is written", async () => {
    await write(correction({ amount: 420 }));
    const stale = correction({ amount: 90 });
    fs.table("investmentContributions").delete(added("investmentContributions")[0]);
    const before = structuredClone([...fs.table("transactions")]);
    await expect(write(stale)).rejects.toMatchObject({ code: "permission-denied" });
    expect([...fs.table("transactions")]).toEqual(before);
    expect(noted.deleted).toEqual([]);
  });

  it("no day still to come, of the expense or of a withdrawal alone", async () => {
    const ahead = new Date(Date.now() + 3 * 24 * 3600e3);
    const records = correction({ amount: 90 });
    const late = <T extends { data: object }>(changes: T[], i: number) => changes.map((c, at) => (at === i ? { ...c, data: { ...c.data, date: ahead } } : c));
    const { refund } = records;
    for (const bad of [{ ...refund, changes: late(refund.changes, 0) }, { ...refund, changes: late(refund.changes, 1) }, { ...refund, contributionChanges: late(refund.contributionChanges, 0) }])
      await expect(write({ ...records, refund: bad })).rejects.toThrow();
    expect(fs.batches).toHaveLength(0);
    expect(figures()).toEqual([250, 250, 250, 750, 500, 250, 250]);
  });

  it("an old pair, tied by a change of its words: deleted, or corrected and deleted, the goal has all its money back once", async () => {
    const old = () => {
      for (const [col, id] of [["investmentContributions", "c-out"], ["transactions", "t-out"]]) delete fs.table(col).get(id)!.paidExpenseId;
      const plain = Object.fromEntries(Object.entries({ ...fs.table("transactions").get("laptop")!, notes: "Από τον στόχο «Laptop»" }).filter(([k]) => !k.startsWith("fromGoal")));
      put("transactions", "laptop", plain);
    };
    const seeded = () => structuredClone({ contributions: [...fs.table("investmentContributions")], transactions: [...fs.table("transactions")] });
    const start = seeded();
    for (const correctedFirst of [false, true]) {
      for (const [id, data] of start.contributions) put("investmentContributions", id, { ...data });
      for (const [id, data] of start.transactions) put("transactions", id, { ...data });
      old();
      await updateTransaction("laptop", { amount: 250, type: "expense", categoryId: "tech", description: "Shop", notes: "for work", accountId: "eb" }, undefined, tieToWrite(pairOldGoalSpends(list().transactions), "laptop"));
      expect([fs.table("transactions").get("t-out")!.paidExpenseId, fs.table("investmentContributions").get("c-out")!.paidExpenseId]).toEqual(["laptop", undefined]);
      if (correctedFirst) {
        await write(correction({ amount: 420 }));
        expect(figures()).toEqual([80, 420, 80, 580, 500, 420, 420]);
      }
      await deleteTransaction("u1", "laptop", undefined, { goalId: "gL" });
      // The two deposits alone: 500 saved, both cards as they were read, nothing spent.
      expect(figures()).toEqual([500, 0, 500, 1000, 500, 0, 0]);
      expect([ids("investmentContributions"), ids("transactions")]).toEqual([["c-eb", "c-rev"], ["t-eb", "t-rev"]]);
    }
  });

  it("for another part of the goal: one field, no figure", async () => {
    const before = figures();
    await write(movedToPart("laptop", "screen"));
    expect([fs.table("transactions").get("laptop")!.goalPartId, figures()]).toEqual(["screen", before]);
    await write(movedToPart("laptop", null));
    expect("goalPartId" in fs.table("transactions").get("laptop")!).toBe(false);
  });

  it("from the screen (useGoalMoney): after each correction the lists on the device are the ones on the server", async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity }, mutations: { retry: false } } });
    const keys = { contributions: investmentKeys.contributions("u1"), transactions: ["transactions", "u1"] };
    client.setQueryData(keys.contributions, rows("investmentContributions"));
    client.setQueryData(keys.transactions, rows("transactions"));
    client.setQueryData(investmentKeys.goals("u1"), rows("investmentGoals"));
    const wrapper = ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client }, children);
    const { result } = renderHook(() => useGoalMoney(), { wrapper });
    const shown = () => ({ contributions: client.getQueryData<InvestmentContribution[]>(keys.contributions)!, transactions: client.getQueryData<Transaction[]>(keys.transactions)! });
    const plain = (all: { id: string }[]) => all.map((row) => Object.fromEntries(Object.entries(row).filter(([k]) => k !== "createdAt" && k !== "updatedAt"))).sort((a, b) => String(a.id).localeCompare(String(b.id)));

    const steps: [Parameters<typeof correction>[0], number[]][] = [
      [{ amount: 420 }, [80, 420, 80, 580, 500, 420, 420]],
      [{ amount: 90, date: day(8) }, [410, 90, 410, 910, 500, 90, 90]],
      // 600 on Revolut: the goal's 500, and 100 of its own.
      [{ amount: 600, accountId: "rev" }, [0, 500, 0, 1000, -100, 600, 500]],
      [{ amount: 250, accountId: "eb", date: day(5) }, [250, 250, 250, 750, 500, 250, 250]],
    ];
    for (const [data, by] of steps) {
      await act(async () => void (await result.current.mutateAsync({ goalId: "gL", records: correction(data, shown()) })));
      expect(figures(shown())).toEqual(by);
      expect(figures()).toEqual(by);
      expect(plain(shown().contributions)).toEqual(plain(rows("investmentContributions")));
      expect(plain(shown().transactions)).toEqual(plain(rows("transactions")));
    }
  });
});
