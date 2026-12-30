import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { enterDemo, exitDemo } from "../../demo/demoMode";
import { memoryCollection, resetMemoryFirestore } from "../../demo/memoryFirestore";
import { saveWorkspaceValue } from "../../firebase/firestore";
import { exchangeRateKeys } from "../../shared/hooks/useCurrencyConverter";
import { resetWorkspaceDeviceCache, useWorkspace, workspaceKeys } from "../../shared/hooks/useWorkspaceSetting";
import { transactionKeys } from "../transactions/hooks/useTransactions";
import { billKeys } from "../bills/billCache";
import { investmentKeys } from "../budget/useInvestments";
import { INCOMES_KEY } from "../incomes/incomesUtils";
import { PLANNER_KEYS } from "../plannerPage/plannerInputs";
import { mergeTargets, planCategoryMerge } from "./categoryMerge";
import { useMergeCategories, useRenamePayee } from "./useNameActions";

// A payee renamed everywhere and two categories made one: what the server holds after, and that the lists on the device say
// the same without reading them again. Over the real data layer and the in-memory server.

vi.mock("firebase/firestore", () => ({ Timestamp: class Timestamp {} }));
vi.mock("../../firebase/config", () => ({ db: {}, auth: {} }));
vi.mock("../../shared/hooks/useAuth", () => ({ useAuth: () => ({ currentUser: { uid: "u1" } }) }));

type Row = Record<string, unknown> & { id: string };
const stamp = { createdAt: new Date(2026, 8, 1), updatedAt: new Date(2026, 8, 1) };
const tx = (description: string, amount: number, categoryId: string, type = "expense") => ({ userId: "u1", type, amount, categoryId, description, date: new Date(2026, 8, 5), ...stamp });
const INCOMES = [{ id: "i1", name: "Winnings", categoryId: "bets-i", amount: 50 }, { id: "i2", name: "Salary", categoryId: "salary", amount: 1450 }];
const LINES = [{ id: "l1", categoryIds: ["bets-x", "games-x"], amount: 80 }, { id: "l2", categoryIds: ["food"], amount: 300 }];
const SEED = () => ({
  users: { u1: { id: "u1", currency: "EUR", savedPayees: ["Lidl", "Bakery"], workspace: { [INCOMES_KEY]: INCOMES, [PLANNER_KEYS.lines]: LINES } } },
  transactions: {
    t1: tx("Lidl", 20.1, "food"),
    t2: tx("lidl ", 35.25, "food"),
    t3: tx("Stake", 10, "bets-x"),
    t4: tx("Stake", 15.5, "bets-x"),
    t5: tx("Won", 40, "bets-i", "income"),
    t6: tx("Board game", 30, "games-x"),
  } as Record<string, Record<string, unknown>>,
  bills: { b1: { userId: "u1", name: "Tipster", amount: 9.99, categoryId: "bets-x", ...stamp }, b2: { userId: "u1", name: "Rent", amount: 500, categoryId: "rent", ...stamp } } as Record<string, Record<string, unknown>>,
  investmentGoals: {
    g1: { userId: "u1", name: "Vegas", targetAmount: 900, categoryId: "bets-x", ...stamp },
    g2: { userId: "u1", name: "Rainy day", targetAmount: 500, categoryId: "aside", ...stamp },
    g3: { userId: "u1", name: "Old one", targetAmount: 100, ...stamp },
  } as Record<string, Record<string, unknown>>,
  categories: Object.fromEntries(["bets-x", "bets-i", "games-x", "games-i", "food"].map((id) => [id, { userId: "u1", name: id.split("-")[0], type: id.endsWith("-i") ? "income" : "expense", ...stamp }])) as Record<string, Record<string, unknown>>,
});

let client: QueryClient;
const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
const stored = (col: string) => Object.entries(memoryCollection(col)).map(([id, data]) => ({ id, ...data })) as Row[];
const KEYS: Record<string, readonly unknown[]> = { transactions: transactionKeys.all("u1"), bills: billKeys.all("u1"), investmentGoals: investmentKeys.goals("u1"), categories: transactionKeys.categories("u1") };
const onScreen = (col: string) => client.getQueryData<Row[]>(KEYS[col]) ?? [];
const facts = (rows: Row[]) => rows.map((r) => `${r.id} ${r.categoryId ?? "-"} ${r.description ?? r.name}`).sort();
const user = () => memoryCollection("users").u1 as { savedPayees: string[]; workspace: Record<string, unknown> };
/** Spent (−) and won (+) per category, in cents. */
const byCategory = (rows: Row[]) => {
  const by: Record<string, number> = {};
  for (const r of rows) by[r.categoryId as string] = (by[r.categoryId as string] ?? 0) + Math.round((r.type === "income" ? 1 : -1) * (r.amount as number) * 100);
  return by;
};
const online = (value: boolean) => Object.defineProperty(navigator, "onLine", { value, configurable: true });

async function mount<T>(hook: () => T) {
  const view = renderHook(() => ({ workspace: useWorkspace(), action: hook() }), { wrapper });
  await waitFor(() => expect(view.result.current.workspace.isSuccess).toBe(true));
  return view;
}

beforeAll(() => enterDemo());
afterAll(() => exitDemo());
beforeEach(() => {
  resetWorkspaceDeviceCache();
  resetMemoryFirestore(SEED());
  client = new QueryClient({ defaultOptions: { queries: { staleTime: 5 * 60 * 1000, retry: false }, mutations: { retry: false } } });
  for (const col of Object.keys(KEYS)) client.setQueryData(KEYS[col], stored(col));
});
afterEach(() => online(true));

describe("a payee renamed", () => {
  it("on exactly the records named, here and on the server, with the suggestions", async () => {
    client.setQueryData(exchangeRateKeys.user("u1"), { id: "u1", savedPayees: ["Lidl", "Bakery"] });
    const { result } = await mount(useRenamePayee);
    await act(() => result.current.action.mutateAsync({ ids: ["t1", "t2"], to: "  Lidl   Hellas ", saved: ["Lidl Hellas", "Bakery"] }));

    for (const rows of [stored("transactions"), onScreen("transactions")]) {
      expect(rows.filter((r) => r.description === "Lidl Hellas").map((r) => r.id).sort()).toEqual(["t1", "t2"]);
      expect(rows.find((r) => r.id === "t3")!.description).toBe("Stake");
    }
    // No figure moves with a name.
    expect(byCategory(onScreen("transactions"))).toEqual(byCategory(Object.entries(SEED().transactions).map(([id, r]) => ({ id, ...r }))));
    expect(user().savedPayees).toEqual(["Bakery", "Lidl Hellas"]);
    expect(client.getQueryData(exchangeRateKeys.user("u1"))).toMatchObject({ savedPayees: ["Lidl Hellas", "Bakery"] });
  });

  it("one never saved leaves the suggestions as they were", async () => {
    const { result } = await mount(useRenamePayee);
    await act(() => result.current.action.mutateAsync({ ids: ["t3"], to: "Bookmaker" }));
    expect(stored("transactions").find((r) => r.id === "t3")!.description).toBe("Bookmaker");
    expect(user().savedPayees).toEqual(["Lidl", "Bakery"]);
  });

  it("refused — one of the records is gone — nothing changes on the device", async () => {
    const { result } = await mount(useRenamePayee);
    const before = facts(onScreen("transactions"));
    await act(() => expect(result.current.action.mutateAsync({ ids: ["t1", "gone"], to: "X shop" })).rejects.toThrow());
    expect(facts(onScreen("transactions"))).toEqual(before);
    expect(facts(stored("transactions"))).toEqual(before);
  });

  it("offline it is not queued", async () => {
    const { result } = await mount(useRenamePayee);
    online(false);
    await act(() => expect(result.current.action.mutateAsync({ ids: ["t1"], to: "X shop" })).rejects.toThrow(/needs a connection/));
    expect(stored("transactions").find((r) => r.id === "t1")!.description).toBe("Lidl");
  });
});

describe("two categories made one", () => {
  const plan = () =>
    planCategoryMerge(
      mergeTargets([{ id: "bets-x", type: "expense" }, { id: "bets-i", type: "income" }], [{ id: "games-x", type: "expense" }, { id: "games-i", type: "income" }])!,
      { transactions: stored("transactions") as never[], bills: stored("bills") as never[], goals: stored("investmentGoals") as never[], incomes: INCOMES, plannerLines: LINES },
    );

  it("every record moves to its own side and the category goes — here as on the server", async () => {
    const { result } = await mount(useMergeCategories);
    await act(() => result.current.action.mutateAsync(plan()));
    for (const col of ["transactions", "bills", "investmentGoals", "categories"]) expect(facts(onScreen(col))).toEqual(facts(stored(col)));
    // By hand: 10 + 15.50 staked beside the 30 already there; the 40 won; food 20.10 + 35.25 untouched.
    expect(byCategory(onScreen("transactions"))).toEqual({ "games-x": -5550, "games-i": 4000, food: -5535 });
    expect(onScreen("bills").map((b) => b.categoryId)).toEqual(["games-x", "rent"]);
    // The goal follows its category, its figure as it was; the others keep their own answer, or none.
    expect(onScreen("investmentGoals").map((g) => [g.name, g.categoryId, g.targetAmount])).toEqual([["Vegas", "games-x", 900], ["Rainy day", "aside", 500], ["Old one", undefined, 100]]);
    expect(onScreen("categories").map((c) => c.id).sort()).toEqual(["food", "games-i", "games-x"]);
  });

  it("the incomes and the Planner's lines move too, a line naming both naming it once", async () => {
    const { result } = await mount(useMergeCategories);
    await act(() => result.current.action.mutateAsync(plan()));
    const incomes = [{ ...INCOMES[0], categoryId: "games-i" }, INCOMES[1]];
    const lines = [{ ...LINES[0], categoryIds: ["games-x"] }, LINES[1]];
    expect(client.getQueryData(workspaceKeys.all("u1"))).toMatchObject({ [INCOMES_KEY]: incomes, [PLANNER_KEYS.lines]: lines });
    await waitFor(() => expect(user().workspace).toMatchObject({ [INCOMES_KEY]: incomes, [PLANNER_KEYS.lines]: lines }), { timeout: 3000 });
  });

  it("the incomes and lines another device added since stay, and move with the rest", async () => {
    const { result } = await mount(useMergeCategories);
    const merge = plan();
    const theirs = { income: { id: "i3", name: "Tips", categoryId: "bets-i", amount: 20 }, line: { id: "l3", categoryIds: ["food"], amount: 70 } };
    await saveWorkspaceValue("u1", INCOMES_KEY, [...INCOMES, theirs.income]);
    await saveWorkspaceValue("u1", PLANNER_KEYS.lines, [theirs.line, LINES[0]]);
    await act(() => result.current.action.mutateAsync(merge));
    const incomes = [{ ...INCOMES[0], categoryId: "games-i" }, INCOMES[1], { ...theirs.income, categoryId: "games-i" }];
    const lines = [theirs.line, { ...LINES[0], categoryIds: ["games-x"] }];
    await waitFor(() => expect(user().workspace).toMatchObject({ [INCOMES_KEY]: incomes, [PLANNER_KEYS.lines]: lines }), { timeout: 3000 });
    expect(client.getQueryData(workspaceKeys.all("u1"))).toMatchObject({ [INCOMES_KEY]: incomes, [PLANNER_KEYS.lines]: lines });
  });

  it("offline nothing at all is written, not even what could wait", async () => {
    const { result } = await mount(useMergeCategories);
    const moving = plan();
    online(false);
    await act(() => expect(result.current.action.mutateAsync(moving)).rejects.toThrow(/needs a connection/));
    expect(client.getQueryData(workspaceKeys.all("u1"))).toMatchObject({ [INCOMES_KEY]: INCOMES, [PLANNER_KEYS.lines]: LINES });
    expect(stored("categories")).toHaveLength(5);
    expect(byCategory(stored("transactions"))["bets-x"]).toBe(-2550);
  });

  it("refused, the lists here stay as the server's and the category is still there", async () => {
    const { result } = await mount(useMergeCategories);
    const moving = plan();
    moving.bills.push({ id: "gone", to: "games-x" });
    await act(() => expect(result.current.action.mutateAsync(moving)).rejects.toThrow());
    for (const col of ["transactions", "bills", "investmentGoals", "categories"]) expect(facts(onScreen(col))).toEqual(facts(stored(col)));
    expect(onScreen("categories").map((c) => c.id)).toContain("bets-x");
  });
});
