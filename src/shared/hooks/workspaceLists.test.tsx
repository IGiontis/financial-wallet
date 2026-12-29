import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

// Every list and map of the workspace that a hook changes: the change made on the copy this device read, sent after the phone has
// changed the account's. Both stay. The ones a page changes itself are in its own tests; bank cards in `twoDevices.test.tsx`.

const api = vi.hoisted(() => ({ workspace: {} as Record<string, unknown> }));
vi.mock("../../firebase/firestore", () => ({
  getUser: async () => ({ workspace: api.workspace }),
  saveWorkspaceValue: async (_uid: string, key: string, value: unknown) => void (api.workspace = { ...api.workspace, [key]: value }),
  newDocId: () => "new",
}));
vi.mock("../../firebase/business", () => ({ deleteBusinessRecords: async () => ({ businessEntries: [], transactions: [] }), deletedBeforeFailure: () => undefined }));
vi.mock("./useAuth", () => ({ useAuth: () => ({ currentUser: { uid: "u1" } }) }));
vi.mock("../../features/transactions/hooks/useTransactions", () => ({
  transactionKeys: { all: (id: string) => ["transactions", id] },
  useTransactions: () => ({ data: [], isLoading: false, isFetched: true }),
  useCategories: () => ({ data: [] }),
  useCreateTransaction: () => ({}),
  useDeleteTransaction: () => ({}),
}));

import { useWorkspaceSetting, useWorkspace, resetWorkspaceDeviceCache } from "./useWorkspaceSetting";
import { useDeclinedSalaries, useIncomes } from "../../features/incomes/useIncomes";
import { useBusinesses, useDeleteBusiness } from "../../features/business/useBusiness";
import { useCategoryPresets } from "../../features/categories/useCategoryPresets";
import { upsertById } from "../../lib/listCache";
import type { Income } from "../../features/incomes/incomesUtils";
import type { Business } from "../types/IndexTypes";

const income = (id: string, over: Partial<Income> = {}) => ({ id, name: id, kind: "other", amount: 100, frequency: "monthly", day: 5, start: "2026-09", ...over }) as Income;
const business = (id: string, name = id): Business => ({ id, name, incomeLines: [{ id: `${id}-in`, name: "Till" }], expenseLines: [] });
const NOW = new Date(2026, 11, 29, 10);
const SAID = { state: "skipped" } as const;

type Case = [what: string, key: string, old: unknown, newer: unknown, change: () => () => unknown, both: unknown];
const CASES: Case[] = [
  ["an income added", "incomes", [income("a")], [income("a"), income("phone")], () => { const { saveIncome } = useIncomes(NOW); return () => saveIncome(income("pc")); }, [income("a"), income("phone"), income("pc")]],
  ["an income corrected", "incomes", [income("a"), income("b")], [income("a", { amount: 70 }), income("b"), income("phone")], () => { const { saveIncome } = useIncomes(NOW); return () => saveIncome(income("b", { amount: 120 })); }, [income("a", { amount: 70 }), income("b", { amount: 120 }), income("phone")]],
  ["an income deleted, one deleted there", "incomes", [income("a"), income("b"), income("c")], [income("a"), income("b")], () => { const { removeIncome } = useIncomes(NOW); return () => removeIncome("a"); }, [income("b")]],
  ["a word about one time", "planner-occurrences", { "income:a:2026-12-05": SAID }, { "income:a:2026-12-05": SAID, "bill:b:2026-12-20": SAID }, () => { const { setOverride } = useIncomes(NOW); return () => setOverride("income:c:2026-12-31", { state: "waiting" }); }, { "income:a:2026-12-05": SAID, "bill:b:2026-12-20": SAID, "income:c:2026-12-31": { state: "waiting" } }],
  ["a word taken back", "planner-occurrences", { "income:a:2026-12-05": SAID }, { "income:a:2026-12-05": SAID, "bill:b:2026-12-20": SAID }, () => { const { setOverride } = useIncomes(NOW); return () => setOverride("income:a:2026-12-05", undefined); }, { "bill:b:2026-12-20": SAID }],
  ["a suggested salary turned down", "incomes-declined-salary", ["900@1"], ["900@1", "1000@5"], () => { const [, decline] = useDeclinedSalaries(); return () => decline("1450@30"); }, ["900@1", "1000@5", "1450@30"]],
  ["a business added", "businesses", [business("a")], [business("a"), business("phone")], () => { const [, change] = useBusinesses(); return () => change(upsertById(business("pc"))); }, [business("a"), business("phone"), business("pc")]],
  ["a business renamed", "businesses", [business("a"), business("b")], [business("a", "Renamed there"), business("b")], () => { const [, change] = useBusinesses(); return () => change(upsertById(business("b", "Renamed here"))); }, [business("a", "Renamed there"), business("b", "Renamed here")]],
  ["a business deleted", "businesses", [business("a"), business("b")], [business("a"), business("b"), business("phone")], () => { const remove = useDeleteBusiness(); return () => remove.mutateAsync("a"); }, [business("b"), business("phone")]],
  ["a ready category hidden", "category-presets", { food: { name: "Φαΐ" } }, { food: { name: "Φαΐ" }, fuel: { icon: "⛽" } }, () => { const { change } = useCategoryPresets(); return () => change(["pets"], { hidden: true }); }, { food: { name: "Φαΐ" }, fuel: { icon: "⛽" }, pets: { hidden: true } }],
  ["a ready category as it was again", "category-presets", { food: { name: "Φαΐ" } }, { food: { name: "Φαΐ" }, fuel: { icon: "⛽" } }, () => { const { change } = useCategoryPresets(); return () => change(["food"], { name: undefined }); }, { fuel: { icon: "⛽" } }],
];

beforeEach(() => {
  localStorage.clear();
  resetWorkspaceDeviceCache();
});

describe("a change made on an old copy, sent to a newer one, keeps both", () => {
  it.each(CASES)("%s (%s)", async (_what, key, old, newer, change, both) => {
    api.workspace = { [key]: old };
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
    const { result, unmount } = renderHook(() => ({ loaded: useWorkspace().isSuccess, shown: useWorkspaceSetting<unknown>(key, null)[0], run: change() }), { wrapper });
    await waitFor(() => expect(result.current.loaded).toBe(true));
    expect(result.current.shown).toEqual(old);

    api.workspace = { [key]: newer };
    await act(async () => void (await result.current.run()));
    // Leaving the screen sends it without the pause.
    unmount();
    await waitFor(() => expect(api.workspace[key]).toEqual(both));
    await waitFor(() => expect(client.getQueryData<Record<string, unknown>>(["workspace", "u1"])![key]).toEqual(both));
  });
});
