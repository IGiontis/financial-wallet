import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";

// «Ήρθε» taken back: the records and the word about the same time are one write. The app's own hooks and data layer over a server
// that keeps its queue (`test/queuedServer.ts`); what the card holds is worked by hand and read on both sides.

vi.mock("../../firebase/firestoreApi", async () => (await import("../../test/queuedServer")).fs.api);
vi.mock("../../firebase/config", () => ({ db: {}, auth: {} }));
vi.mock("../../lib/localStore", async () => (await import("../../test/queuedServer")).fs.localStore);
vi.mock("../../shared/hooks/useAuth", () => ({ useAuth: () => ({ currentUser: { uid: "u1" } }) }));
vi.mock("../../shared/hooks/useHasAccess", () => ({ useHasAccess: () => true }));
vi.mock("react-toastify", () => ({ toast: { error: vi.fn(), warning: vi.fn(), success: vi.fn(), info: vi.fn() } }));

import { toast } from "react-toastify";
import { allLanded, closeApp, endOfTest, settle, startOfTest, wrapper } from "../../test/queuedApp";
import { fs, type Data } from "../../test/queuedServer";
import type { Transaction } from "../../shared/types/IndexTypes";
import { ACCOUNTS_KEY, CHECK_INS_KEY, expectedByAccount, readCheckIns, type BalanceCheckIn, type MoneyAccount } from "../accounts/accountsUtils";
import { useMoneyAccounts } from "../accounts/useMoneyAccounts";
import type { OccurrenceOverride } from "../plannerPage/plannerActuals";
import { PLANNER_KEYS } from "../plannerPage/plannerInputs";
import { INCOMES_KEY, undoableArrivals, type Income } from "./incomesUtils";
import { useIncomes, useRecordArrival, useUndoArrival } from "./useIncomes";

const day = (d: number) => new Date(2027, 0, d);
const mine = { userId: "u1", createdAt: day(1), updatedAt: day(1) };
const ALPHA: MoneyAccount = { id: "alpha", name: "Alpha", kind: "bank", main: true };
const wage: Income = { id: "wage", name: "Wage", kind: "work", amount: 1000, frequency: "monthly", day: 10, start: "2027-01", accountId: "alpha" };
const TIME = "income:wage:2027-01-10";
const OTHER = "income:rent:2027-01-05";
const part = (id: string, amount: number) => ({ ...mine, id, type: "income", amount, date: day(11), categoryId: "c", description: "Wage", accountId: "alpha", incomeId: "wage", incomeDue: "2027-01-10" }) as Transaction;

// Alpha was read at 900 on the 5th. The wage came on the 11th in two parts, 600 and 400: Alpha holds 1,900.
const HELD = { came: 1900, notCome: 900 };
const words: Record<string, OccurrenceOverride> = { [TIME]: { state: "received", date: "2027-01-11", amount: 1000 }, [OTHER]: { state: "skipped" } };
const workspace = {
  [ACCOUNTS_KEY]: [ALPHA],
  [CHECK_INS_KEY]: [{ id: "r5", at: day(5).toISOString(), amounts: { alpha: 900 } }] as BalanceCheckIn[],
  [INCOMES_KEY]: [wage],
  [PLANNER_KEYS.occurrences]: words,
};
const SEED: Record<string, Data> = {
  "users/u1": { id: "u1", currency: "EUR", workspace },
  "transactions/a": { ...part("a", 600) },
  "transactions/b": { ...part("b", 400) },
};

async function openApp() {
  const view = renderHook(
    () => {
      const incomes = useIncomes();
      return { incomes, money: useMoneyAccounts(), undo: useUndoArrival(incomes.overrides, incomes.setOverride), record: useRecordArrival() };
    },
    { wrapper },
  );
  await waitFor(() => expect(view.result.current.incomes.missing || view.result.current.money.missing).toBe(false));
  await settle();
  return view;
}
type App = Awaited<ReturnType<typeof openApp>>;

const arrivals = ({ result }: App) => undoableArrivals(wage, result.current.incomes.statuses, result.current.incomes.transactions);
const undo = (app: App, close = vi.fn()) => {
  const [arrival] = arrivals(app);
  act(() => void app.result.current.undo(arrival, close));
  return close;
};
const wageIs = (app: App) => app.result.current.incomes.statuses.find((s) => s.key === TIME)?.state;
const onScreen = ({ result }: App) => {
  const { checkIns, transactions } = result.current.money;
  return expectedByAccount([ALPHA], readCheckIns(checkIns, [ALPHA], transactions).at(-1), transactions).alpha;
};
/** The reading, and every record after its day, added up from the documents themselves: no helper of the app's. */
const onServer = () => 900 + [...fs.state.server].filter(([path]) => path.startsWith("transactions/")).reduce((sum, [, d]) => sum + (d.amount as number), 0);
const storedWords = () => (fs.state.server.get("users/u1")!.workspace as Data)[PLANNER_KEYS.occurrences];

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  startOfTest(SEED);
});
afterEach(endOfTest);

describe("«Ήρθε» taken back", () => {
  it("takes the records and the word in one write, off the screen at once: 1,900 − 600 − 400", async () => {
    const app = await openApp();
    expect([onScreen(app), onServer(), wageIs(app)]).toEqual([HELD.came, HELD.came, "arrived"]);
    fs.state.ackMs = 200;
    const close = undo(app);
    await settle(60);
    expect([onScreen(app), onServer(), wageIs(app)]).toEqual([HELD.notCome, HELD.came, "late"]);
    expect(close).not.toHaveBeenCalled();
    await allLanded();
    expect(fs.state.commits).toEqual([["delete transactions/a", "delete transactions/b", "update users/u1", "update users/u1"]]);
    expect(storedWords()).toEqual({ [OTHER]: { state: "skipped" } });
    expect([onScreen(app), onServer(), wageIs(app)]).toEqual([HELD.notCome, HELD.notCome, "late"]);
    expect(close).toHaveBeenCalledOnce();
    expect(toast.success).toHaveBeenCalledOnce();
  });

  it("refused: the records and the word are all as they were, here and there, and it says so", async () => {
    const app = await openApp();
    fs.state.refuse = () => true;
    const close = undo(app);
    await allLanded();
    expect(storedWords()).toEqual(words);
    expect(app.result.current.incomes.overrides).toEqual(words);
    expect([onScreen(app), onServer(), wageIs(app)]).toEqual([HELD.came, HELD.came, "arrived"]);
    expect(close).not.toHaveBeenCalled();
    expect([vi.mocked(toast.error).mock.calls.length, vi.mocked(toast.success).mock.calls.length]).toEqual([1, 0]);

    fs.state.refuse = undefined;
    undo(app);
    await allLanded();
    expect(storedWords()).toEqual({ [OTHER]: { state: "skipped" } });
    expect([onScreen(app), onServer(), wageIs(app)]).toEqual([HELD.notCome, HELD.notCome, "late"]);
  });

  it("the app closed before the answer: when it opens again both have gone", async () => {
    const app = await openApp();
    fs.state.ackMs = 200;
    undo(app);
    // The records are looked for first; then the write is on the disk.
    await act(() => vi.waitUntil(() => fs.state.queue.length === 1, { interval: 1 }));
    await closeApp(app);
    fs.state.ackMs = 2;
    void fs.send();
    const again = await openApp();
    await allLanded();
    expect(storedWords()).toEqual({ [OTHER]: { state: "skipped" } });
    expect([onScreen(again), onServer(), wageIs(again)]).toEqual([HELD.notCome, HELD.notCome, "late"]);
  });

  it("with no connection it writes nothing, now or when it returns", async () => {
    const app = await openApp();
    act(() => fs.signal(false));
    undo(app);
    await settle();
    expect(toast.error).toHaveBeenCalledOnce();
    expect(fs.state.queue).toEqual([]);
    act(() => fs.signal(true));
    await allLanded();
    expect(fs.state.commits).toEqual([]);
    expect(storedWords()).toEqual(words);
    expect([onScreen(app), onServer(), wageIs(app)]).toEqual([HELD.came, HELD.came, "arrived"]);
  });

  it("what another device has said since stays", async () => {
    const app = await openApp();
    const since: Record<string, OccurrenceOverride> = { ...words, "income:allowance:2027-01-20": { state: "waiting" }, [OTHER]: { date: "2027-01-22" } };
    fs.elsewhere({ "users/u1": { workspace: { ...workspace, [PLANNER_KEYS.occurrences]: since } } });
    undo(app);
    await allLanded();
    const { [TIME]: _gone, ...rest } = since;
    expect(storedWords()).toEqual(rest);
  });

  it("a record another device has deleted is not named: the other one and the word go", async () => {
    const app = await openApp();
    fs.elsewhere({ "transactions/a": null });
    undo(app);
    await allLanded();
    expect(fs.state.refused).toEqual([]);
    expect(fs.state.commits).toEqual([["delete transactions/b", "update users/u1", "update users/u1"]]);
    expect([onScreen(app), onServer(), wageIs(app)]).toEqual([HELD.notCome, HELD.notCome, "late"]);
  });

  it("something else said of the time, as a moved day, is kept", async () => {
    const moved = { [TIME]: { date: "2027-01-12" } };
    fs.state.server.set("users/u1", { ...SEED["users/u1"], workspace: { ...workspace, [PLANNER_KEYS.occurrences]: moved } });
    const app = await openApp();
    undo(app);
    await allLanded();
    expect(storedWords()).toEqual(moved);
    expect([onScreen(app), onServer(), wageIs(app)]).toEqual([HELD.notCome, HELD.notCome, "late"]);
  });

  it("come by a word alone: the word is taken back, and no record is touched", async () => {
    fs.state.server.delete("transactions/a");
    fs.state.server.delete("transactions/b");
    const app = await openApp();
    expect(arrivals(app)[0].transactionIds).toEqual([]);
    undo(app);
    await vi.waitUntil(() => fs.state.commits.length > 0, { timeout: 5000 });
    await allLanded();
    expect(fs.state.commits).toEqual([["update users/u1"]]);
    expect(storedWords()).toEqual({ [OTHER]: { state: "skipped" } });
    expect(wageIs(app)).toBe("late");
  });
});

describe("«Ήρθε» said", () => {
  it("is one document: nothing can be left half said", async () => {
    fs.state.server.delete("transactions/a");
    fs.state.server.delete("transactions/b");
    fs.state.server.set("users/u1", { ...SEED["users/u1"], workspace: { ...workspace, [PLANNER_KEYS.occurrences]: { [TIME]: { state: "waiting" } } } });
    const app = await openApp();
    const time = app.result.current.incomes.statuses.find((s) => s.key === TIME)!;
    act(() => void app.result.current.record(wage, time, { amount: 1000, date: day(11), categoryId: "c", accountId: "alpha" }));
    await allLanded();
    expect(fs.state.commits).toHaveLength(1);
    expect(fs.state.commits[0]).toEqual([expect.stringMatching(/^set transactions\//)]);
    expect([onScreen(app), onServer(), wageIs(app)]).toEqual([HELD.came, HELD.came, "arrived"]);
  });
});
