import { useSyncExternalStore } from "react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEventBase from "@testing-library/user-event";
import i18n from "../../i18n";
import type { Category } from "../../shared/types/IndexTypes";
import type { CategoryMergePlan } from "../names/categoryMerge";
import { offered, pickFrom } from "../../test/selectField";
import CategoryManager from "./CategoryManager";

// The ready categories, changed by one user: another name or icon, hidden, and back again. What is stored is one map on
// the user document; the shared documents are never written.

const userEvent = userEventBase.setup({ delay: null });

const state = vi.hoisted(() => ({
  categories: [] as unknown[],
  transactions: [] as unknown[],
  settings: {} as Record<string, unknown>,
  heard: new Set<() => void>(),
  update: vi.fn(async () => {}),
  remove: vi.fn(async () => {}),
  merge: vi.fn(async (plan: unknown) => void plan),
}));

vi.mock("../../shared/hooks/useWorkspaceSetting", () => ({
  useWorkspaceSetting: (key: string, initial: unknown) => {
    const value = useSyncExternalStore(
      (on) => (state.heard.add(on), () => state.heard.delete(on)),
      () => state.settings[key] ?? initial,
    );
    const set = (next: unknown) => {
      state.settings = { ...state.settings, [key]: typeof next === "function" ? (next as (old: unknown) => unknown)(state.settings[key] ?? initial) : next };
      state.heard.forEach((on) => on());
    };
    return [value, set];
  },
}));
vi.mock("../transactions/hooks/useTransactions", async () => {
  const { applyPresets } = await import("../../shared/utils/categoryPresets");
  const { useCategoryPresets } = await import("./useCategoryPresets");
  const { useMemo } = await import("react");
  return {
    useCategories: () => {
      const { presets } = useCategoryPresets();
      return { data: useMemo(() => applyPresets(state.categories as Category[], presets), [presets]), isLoading: false };
    },
    useTransactions: () => ({ data: state.transactions, isSuccess: true }),
    useCreateCategoryScope: () => ({ mutateAsync: vi.fn() }),
    useUpdateCategoryGroup: () => ({ mutateAsync: state.update }),
    useDeleteCategoryGroup: () => ({ mutateAsync: state.remove }),
  };
});
vi.mock("../bills/useBills", () => ({ useBills: () => ({ data: [], isSuccess: true }) }));
vi.mock("../budget/useInvestments", () => ({ useInvestmentGoals: () => ({ data: [], missing: false, isError: false }) }));
vi.mock("../incomes/useIncomes", () => ({ useIncomeList: () => ({ incomes: [], isLoading: false }) }));
vi.mock("../../shared/hooks/useOfflineGuard", () => ({ useOfflineGuard: () => ({ locked: false, reason: undefined }) }));
vi.mock("../names/useNameActions", () => ({ useMergeCategories: () => ({ mutateAsync: state.merge }) }));

const cat = (id: string, name: string, type: "income" | "expense" = "expense", isDefault = true) => ({ id, name, type, icon: "🎲", isDefault, userId: isDefault ? null : "u" }) as Category;
const stored = () => state.settings["category-presets"];
const listed = (list = "Expenses") => within(screen.getByRole("list", { name: list })).getAllByRole("listitem").map((r) => r.textContent);
const press = (name: string | RegExp) => userEvent.click(screen.getByRole("button", { name }));
const menu = (row: string) => press(`Actions for “${row}”`);
const choose = async (row: string, item: string) => {
  await menu(row);
  await userEvent.click(await screen.findByRole("menuitem", { name: item }));
};
const rename = async (to: string) => {
  const field = screen.getByPlaceholderText("e.g. Car instalments");
  await userEvent.clear(field);
  await userEvent.type(field, to);
  await press("Save");
};

beforeAll(async () => {
  window.matchMedia = ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
  await i18n.changeLanguage("en");
});
beforeEach(() => {
  state.categories = [cat("pet", "Pet"), cat("food", "Groceries"), cat("other", "Other Expense"), cat("bet-x", "Sports Betting"), cat("bet-i", "Sports Betting", "income")];
  state.transactions = [{ id: "t1", categoryId: "food" }, { id: "t2", categoryId: "food" }];
  state.settings = {};
  vi.clearAllMocks();
});

describe("a ready category", () => {
  it("renamed: the row says what it was, only this user's map is written, and it goes back", async () => {
    render(<CategoryManager />);
    await choose("Groceries", "Name and icon");
    expect(screen.getByPlaceholderText("e.g. Car instalments")).toHaveValue("Groceries");
    await rename("Supermarket");
    expect(stored()).toEqual({ food: { name: "Supermarket" } });
    expect(state.update).not.toHaveBeenCalled();
    expect(listed()).toContainEqual(expect.stringMatching(/Supermarket.*was “Groceries”.*2 transactions/));

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await choose("Supermarket", "Back to the original");
    expect(stored()).toEqual({});
    expect(listed()).toContainEqual(expect.stringMatching(/Groceries.*2 transactions/));
  });

  it("on both sides: both halves take the name", async () => {
    render(<CategoryManager />);
    await choose("Sports Betting", "Name and icon");
    await rename("Bets");
    expect(stored()).toEqual({ "bet-x": { name: "Bets" }, "bet-i": { name: "Bets" } });
    expect(listed("Both")).toHaveLength(1);
  });

  it("does not go back to a name another category has taken", async () => {
    state.categories.push(cat("mine", "Groceries", "expense", false));
    state.settings = { "category-presets": { food: { name: "Supermarket" } } };
    render(<CategoryManager />);
    await choose("Supermarket", "Back to the original");
    expect(stored()).toEqual({ food: { name: "Supermarket" } });
  });

  it("with nothing in it is hidden at once, and one press brings it back", async () => {
    render(<CategoryManager />);
    await choose("Pet", "Hide");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(stored()).toEqual({ pet: { hidden: true } });
    expect(listed().join()).not.toContain("Pet");
    expect(screen.queryByRole("list", { name: "Hidden" })).toBeNull();
    await press(/^Hidden/);
    expect(listed("Hidden")).toEqual([expect.stringContaining("Pet")]);
    await press("Show “Pet”");
    expect(stored()).toEqual({});
    expect(listed().join()).toContain("Pet");
  });

  it("a search finds a hidden one", async () => {
    state.settings = { "category-presets": { pet: { hidden: true } } };
    render(<CategoryManager />);
    await userEvent.type(screen.getByRole("searchbox"), "pet");
    expect(listed("Hidden")).toEqual([expect.stringContaining("Pet")]);
  });

  it("with records asks where they go; they move, it is hidden, and nothing is deleted", async () => {
    state.settings = { "category-presets": { pet: { hidden: true } } };
    render(<CategoryManager />);
    await choose("Groceries", "Hide");
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByTestId("category-in-use")).toHaveTextContent("2 transactions");
    // A hidden one is no place to move them to.
    expect((await offered(within(dialog).getByRole("combobox"))).join()).not.toContain("Pet");
    await pickFrom(within(dialog).getByRole("combobox"), /Other/);
    await userEvent.click(within(dialog).getByRole("button", { name: "Move and hide" }));
    const plan = state.merge.mock.calls[0][0] as CategoryMergePlan;
    expect(plan.transactions).toEqual([{ id: "t1", to: "other" }, { id: "t2", to: "other" }]);
    expect(plan.deleteIds).toEqual([]);
    expect(state.remove).not.toHaveBeenCalled();
    await waitFor(() => expect(stored()).toEqual({ pet: { hidden: true }, food: { hidden: true } }));
  });

  it("stays on the lists when its records did not move", async () => {
    state.merge.mockRejectedValueOnce(new Error("refused"));
    render(<CategoryManager />);
    await choose("Groceries", "Hide");
    const dialog = screen.getByRole("dialog");
    await pickFrom(within(dialog).getByRole("combobox"), /Other/);
    await userEvent.click(within(dialog).getByRole("button", { name: "Move and hide" }));
    await waitFor(() => expect(state.merge).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(listed().join()).toContain("Groceries"));
    expect(stored()).toBeUndefined();
  });

  it("the one that takes what fits nowhere cannot be hidden", async () => {
    render(<CategoryManager />);
    await menu("Other Expense");
    expect((await screen.findAllByRole("menuitem")).map((i) => i.textContent)).toEqual(["Name and icon"]);
  });
});
