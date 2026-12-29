import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { allLanded, closeApp, endOfTest, settle, startOfTest, wrapper } from "../../test/queuedApp";
import { fs, type Data } from "../../test/queuedServer";
import { currentBalance } from "../../shared/utils/balance";
import { isEarning, isSpending } from "../../shared/utils/moneyModel";
import { useDebts } from "../debts/useDebts";
import { useTransactions } from "../transactions/hooks/useTransactions";
import { coveredFundingVars } from "./coveredFunding";
import { useCoveredFunding } from "./useCoveredFunding";
import { useAllContributions } from "./useInvestments";

// Nikos pays 550,55 of the trip: the goal's deposit, the debt to him, the expense and the debt's money, all or none. Figures by hand,
// read from the lists the device holds and from the server's documents.

vi.mock("../../firebase/firestoreApi", async () => (await import("../../test/queuedServer")).fs.api);
vi.mock("../../firebase/config", () => ({ db: {}, auth: {} }));
vi.mock("../../lib/localStore", async () => (await import("../../test/queuedServer")).fs.localStore);
vi.mock("../../shared/hooks/useAuth", () => ({ useAuth: () => ({ currentUser: { uid: "u1" } }) }));
vi.mock("react-toastify", () => ({ toast: { error: vi.fn(), warning: vi.fn(), success: vi.fn() } }));

const day = (d: number) => new Date(2027, 0, d);
const mine = { userId: "u1", createdAt: day(1), updatedAt: day(1) };
const SEED: Record<string, Data> = {
  "users/u1": { id: "u1", currency: "EUR" },
  "investmentGoals/trip": { ...mine, name: "Trip", goalType: "targeted", targetAmount: 2000, isActive: true, isCompleted: false },
  "transactions/salary": { ...mine, type: "income", amount: 1000, date: day(2), categoryId: "work", description: "Salary" },
};
const paid = () => coveredFundingVars({ goal: { id: "trip", name: "Trip" }, who: "Nikos", amount: 550.55, date: day(10), categoryId: "travel", notes: "", expenseNotes: "" });

async function openApp() {
  const view = renderHook(() => ({ debts: useDebts(), transactions: useTransactions(), contributions: useAllContributions(), fund: useCoveredFunding() }), { wrapper });
  await waitFor(() => {
    const { debts, transactions, contributions } = view.result.current;
    expect(!!debts.data && !!transactions.data && !!contributions.data).toBe(true);
  });
  await settle();
  return view;
}
type Money = { amount: number; type?: string; debtPart?: string };
const total = (rows: Money[]) => Math.round(rows.reduce((s, r) => s + r.amount, 0) * 100) / 100;
const onScreen = (app: Awaited<ReturnType<typeof openApp>>) => {
  const { debts, transactions, contributions } = app.result.current;
  const rows = transactions.data!;
  return { balance: currentBalance(rows), spent: total(rows.filter(isSpending)), earned: total(rows.filter(isEarning)), goal: total(contributions.data!), owed: total(debts.data!.map((d) => ({ amount: d.remaining }))) };
};
/** The server's documents, added up without the app's helpers. */
const onServer = () => {
  const docs = (name: string) => [...fs.state.server].filter(([path]) => path.startsWith(`${name}/`)).map(([, data]) => data as Money);
  const tx = docs("transactions");
  const plain = tx.filter((r) => !r.debtPart);
  const of = (type: string, rows: Money[]) => total(rows.filter((r) => r.type === type));
  return { balance: Math.round((of("income", tx) - of("expense", tx)) * 100) / 100, spent: of("expense", plain), earned: of("income", plain), goal: total(docs("investmentContributions")), owed: total(docs("debts")) };
};
const BEFORE = { balance: 1000, spent: 0, earned: 1000, goal: 0, owed: 0 };
// No card of the user's moved: 1.000 + 550,55 borrowed − 550,55 spent. Borrowed money is not earned.
const AFTER = { balance: 1000, spent: 550.55, earned: 1000, goal: 550.55, owed: 550.55 };

beforeEach(() => {
  startOfTest(SEED);
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(endOfTest);

describe("someone pays part of a goal", () => {
  it("on screen at once, then stored in one batch, the debt's money with it", async () => {
    const app = await openApp();
    expect([onScreen(app), onServer()]).toEqual([BEFORE, BEFORE]);
    fs.state.ackMs = 40;
    act(() => app.result.current.fund.mutate(paid()));
    await settle(10);
    expect([onScreen(app), onServer()]).toEqual([AFTER, BEFORE]);
    await allLanded();
    expect([onScreen(app), onServer()]).toEqual([AFTER, AFTER]);
    expect(fs.state.commits).toHaveLength(1);
    expect(fs.state.commits[0].map((op) => op.replace(/new-\w+-\d+/, "…"))).toEqual(["set investmentContributions/…", "set debts/…", "set transactions/…", "set transactions/debt_…", "update users/u1"]);
  });

  it("the debts are read once more, not twice, and hold the new one", async () => {
    const app = await openApp();
    const getDocs = vi.spyOn(fs.api, "getDocs");
    act(() => app.result.current.fund.mutate(paid()));
    await allLanded();
    const asked = getDocs.mock.calls.map(([q]) => q.name).sort();
    expect(asked).toEqual(["debtPayments", "debts"]);
    expect([onScreen(app), onServer()]).toEqual([AFTER, AFTER]);
  });

  it("pressed twice with the same form: once", async () => {
    const app = await openApp();
    const vars = paid();
    act(() => {
      app.result.current.fund.mutate(vars);
      app.result.current.fund.mutate(vars);
    });
    await allLanded();
    expect([onScreen(app), onServer()]).toEqual([AFTER, AFTER]);
    expect(fs.state.commits).toHaveLength(1);
  });

  it("the debt's money refused: none of the four is kept", async () => {
    const app = await openApp();
    fs.state.refuse = (names) => names.some((op) => op.startsWith("set transactions/debt_"));
    act(() => app.result.current.fund.mutate(paid()));
    await allLanded();
    expect([onScreen(app), onServer()]).toEqual([BEFORE, BEFORE]);
    expect(fs.state.commits).toEqual([]);
  });

  it("saved offline and the app closed: all four there, opened again offline and then with a connection", async () => {
    const app = await openApp();
    act(() => fs.signal(false));
    act(() => app.result.current.fund.mutate(paid()));
    await settle(10);
    expect(onScreen(app)).toEqual(AFTER);
    await closeApp(app);
    const offline = await openApp();
    expect([onScreen(offline), onServer()]).toEqual([AFTER, BEFORE]);
    await closeApp(offline);
    act(() => fs.signal(true));
    const online = await openApp();
    await allLanded();
    expect([onScreen(online), onServer()]).toEqual([AFTER, AFTER]);
  });
});
