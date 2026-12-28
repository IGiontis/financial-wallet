import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";

// An expense a bank reading had already counted, corrected: the record and the reading are one write. The app's own hooks and data
// layer over a server that keeps its queue (`test/queuedServer.ts`); what the card holds is worked by hand and read on both sides.

vi.mock("../../firebase/firestoreApi", async () => (await import("../../test/queuedServer")).fs.api);
vi.mock("../../firebase/config", () => ({ db: {}, auth: {} }));
vi.mock("../../lib/localStore", async () => (await import("../../test/queuedServer")).fs.localStore);
vi.mock("../../shared/hooks/useAuth", () => ({ useAuth: () => ({ currentUser: { uid: "u1" } }) }));
vi.mock("../../shared/hooks/useHasAccess", () => ({ useHasAccess: () => true }));
vi.mock("react-toastify", () => ({ toast: { error: vi.fn(), warning: vi.fn(), success: vi.fn(), info: vi.fn() } }));

import { allLanded, closeApp, endOfTest, settle, startOfTest, wrapper } from "../../test/queuedApp";
import { fs, type Data } from "../../test/queuedServer";
import type { Transaction } from "../../shared/types/IndexTypes";
import { useGoalMoney } from "../budget/useInvestments";
import { useUpdateTransaction } from "../transactions/hooks/useTransactions";
import { ACCOUNTS_KEY, CHECK_INS_KEY, expectedByAccount, readCheckIns, type BalanceCheckIn, type MoneyAccount } from "./accountsUtils";
import { settleReadings, showReadings } from "./countedReadings";
import { useMoneyAccounts } from "./useMoneyAccounts";
import { QueryClient } from "@tanstack/react-query";
import { workspaceKeys } from "../../shared/hooks/useWorkspaceSetting";

const day = (d: number) => new Date(2027, 0, d);
const mine = { userId: "u1", createdAt: day(1), updatedAt: day(1) };
const ALPHA: MoneyAccount = { id: "alpha", name: "Alpha", kind: "bank", main: true };
const reading = (id: string, at: Date, alpha: number): BalanceCheckIn => ({ id, at: at.toISOString(), amounts: { alpha } });

// Shoes for 100 on the 3rd; on the 5th Alpha was read at 900, the shoes counted. Corrected to 80, Alpha held 920 all along.
const shoes = { ...mine, id: "shoes", type: "expense", amount: 100, date: day(3), categoryId: "c", description: "Shoes", accountId: "alpha" } as Transaction;
const SEED: Record<string, Data> = {
  "users/u1": { id: "u1", currency: "EUR", workspace: { [ACCOUNTS_KEY]: [ALPHA], [CHECK_INS_KEY]: [reading("r5", day(5), 900)] } },
  "transactions/shoes": { ...shoes },
  "investmentGoals/trip": { ...mine, name: "Trip", goalType: "targeted", targetAmount: 500, isActive: true, isCompleted: false },
};
const correction = { transactionId: "shoes", data: { amount: 80 }, counted: { accounts: [ALPHA], moves: [{ was: shoes, is: { ...shoes, amount: 80 } }] } };

async function openApp() {
  const view = renderHook(() => ({ money: useMoneyAccounts(), update: useUpdateTransaction(), goal: useGoalMoney() }), { wrapper });
  await waitFor(() => expect(view.result.current.money.missing).toBe(false));
  await settle();
  return view;
}
type App = Awaited<ReturnType<typeof openApp>>;

const alphaOf = (checkIns: BalanceCheckIn[], transactions: Transaction[]) => expectedByAccount([ALPHA], readCheckIns(checkIns, [ALPHA], transactions).at(-1), transactions).alpha;
const onScreen = (app: App) => alphaOf(app.result.current.money.checkIns, app.result.current.money.transactions);
const storedReadings = () => (fs.state.server.get("users/u1")!.workspace as Data)[CHECK_INS_KEY] as BalanceCheckIn[];
/** The server's last reading, and what the records after its day have moved since: no helper of the app's. */
const onServer = () => {
  const last = storedReadings().at(-1)!;
  const since = [...fs.state.server].filter(([path, d]) => path.startsWith("transactions/") && (d.date as Date) > new Date(last.at)).map(([, d]) => (d.type === "income" ? 1 : -1) * (d.amount as number));
  return last.amounts.alpha + since.reduce((a, b) => a + b, 0);
};

beforeEach(() => {
  localStorage.clear();
  startOfTest(SEED);
});
afterEach(endOfTest);

describe("an expense a reading had counted, corrected", () => {
  it("goes with the reading in one write, on screen at once: 900 + 20", async () => {
    const app = await openApp();
    expect(onScreen(app)).toBe(900);
    fs.state.ackMs = 200;
    act(() => app.result.current.update.mutate(correction));
    await settle(40);
    expect([onScreen(app), onServer()]).toEqual([920, 900]);
    await allLanded();
    expect(fs.state.commits).toEqual([["update users/u1", "update transactions/shoes"]]);
    expect([onScreen(app), onServer()]).toEqual([920, 920]);
  });

  it("made offline and the app closed at once: both land when it opens again", async () => {
    const app = await openApp();
    act(() => fs.signal(false));
    act(() => app.result.current.update.mutate(correction));
    await settle();
    await closeApp(app);
    localStorage.clear();
    act(() => fs.signal(true));
    const again = await openApp();
    await allLanded();
    expect(fs.state.server.get("transactions/shoes")!.amount).toBe(80);
    expect([onScreen(again), onServer()]).toEqual([920, 920]);
  });

  it("refused, as the expense is gone elsewhere: the reading stays as it was, here too", async () => {
    const app = await openApp();
    fs.elsewhere({ "transactions/shoes": null });
    act(() => app.result.current.update.mutate(correction));
    await allLanded();
    expect(new Set(fs.state.refused)).toEqual(new Set(["update transactions/shoes"]));
    expect(storedReadings()).toEqual([reading("r5", day(5), 900)]);
    expect(app.result.current.money.checkIns).toEqual([reading("r5", day(5), 900)]);
  });

  it("with a reading another device has taken since: that one stays, corrected as well, and shows here", async () => {
    const app = await openApp();
    // On the 9th the other device read 700, the shoes counted in it too.
    fs.elsewhere({ "users/u1": { workspace: { [ACCOUNTS_KEY]: [ALPHA], [CHECK_INS_KEY]: [reading("r5", day(5), 900), reading("r9", day(9), 700)] } } });
    act(() => app.result.current.update.mutate(correction));
    await allLanded();
    expect(storedReadings().map((r) => [r.id, r.amounts.alpha])).toEqual([["r5", 920], ["r9", 720]]);
    expect([onScreen(app), onServer()]).toEqual([720, 720]);
  });

  it("without readings to correct, names the expense alone", async () => {
    const app = await openApp();
    act(() => app.result.current.update.mutate({ transactionId: "shoes", data: { description: "Boots" } }));
    await allLanded();
    expect(fs.state.commits).toEqual([["update transactions/shoes"]]);
  });

  it("paid by a goal: the goal's records and the reading are one write too, and a refusal takes both back", async () => {
    const app = await openApp();
    const records = { contributions: [], transactions: [], ties: [{ id: "shoes", amount: 80 }] };
    const save = { goalId: "trip", records, counted: correction.counted } as unknown as Parameters<typeof app.result.current.goal.mutate>[0];
    fs.state.refuse = () => true;
    act(() => app.result.current.goal.mutate(save));
    await allLanded();
    expect([onScreen(app), onServer()]).toEqual([900, 900]);
    fs.state.refuse = undefined;
    act(() => app.result.current.goal.mutate(save));
    await allLanded();
    expect(fs.state.commits).toEqual([["update users/u1", "update transactions/shoes"]]);
    expect([onScreen(app), onServer()]).toEqual([920, 920]);
  });
});

describe("the readings on screen while the save is on its way", () => {
  const counted = { accounts: [ALPHA], moves: [{ was: shoes, is: { ...shoes, amount: 80 } }] };
  const start = () => {
    const client = new QueryClient();
    client.setQueryData(workspaceKeys.all("u1"), { [ACCOUNTS_KEY]: [ALPHA], [CHECK_INS_KEY]: [reading("r5", day(5), 900)] });
    const alpha = () => (client.getQueryData<Data>(workspaceKeys.all("u1"))![CHECK_INS_KEY] as BalanceCheckIn[]).map((r) => r.amounts.alpha);
    return { client, alpha };
  };

  it("show the correction at once, and go back when it is refused", () => {
    const { client, alpha } = start();
    const preview = showReadings(client, "u1", counted);
    expect(alpha()).toEqual([920]);
    settleReadings(client, "u1", preview, undefined);
    expect(alpha()).toEqual([900]);
  });

  it("a reading taken meanwhile stays, whatever the save answered", () => {
    const { client, alpha } = start();
    const preview = showReadings(client, "u1", counted);
    client.setQueryData(workspaceKeys.all("u1"), { [CHECK_INS_KEY]: [reading("r5", day(5), 920), reading("r9", day(9), 700)] });
    settleReadings(client, "u1", preview, undefined);
    expect(alpha()).toEqual([920, 700]);
  });
});
