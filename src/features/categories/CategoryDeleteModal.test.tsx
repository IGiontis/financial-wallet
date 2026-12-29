import { beforeAll, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEventBase from "@testing-library/user-event";
import type { ComponentProps } from "react";
import i18n from "../../i18n";
import type { Category } from "../../shared/types/IndexTypes";
import { groupCategories } from "../../shared/utils/categoryNames";
import { expectNoErrors } from "../../test/noEarlyErrors";
import { offered, pickFrom } from "../../test/selectField";
import type { CategoryMergePlan } from "../names/categoryMerge";
import { CategoryDeleteModal } from "./CategoryDeleteModal";

// A category deleted with records in it: where they go, and what that does, before anything is done.

const userEvent = userEventBase.setup({ delay: null });
const cat = (id: string, name: string, type: "income" | "expense") => ({ id, name, type, icon: "🎲", isDefault: false, userId: "u" }) as Category;
const GROUPS = groupCategories([cat("coffee", "Kafedes", "expense"), cat("out", "Eating out", "expense"), cat("fun", "Fun", "expense"), cat("pay", "Pay", "income"), cat("bets-x", "Bets", "expense"), cat("bets-i", "Bets", "income")]);
const group = (name: string) => GROUPS.find((g) => g.name === name)!;

const many = (n: number, categoryId: string) => Array.from({ length: n }, (_, i) => ({ id: `${categoryId}-${i}`, categoryId }));
const SOURCES = {
  transactions: [...many(34, "coffee"), ...many(112, "out"), ...many(2, "bets-i")],
  bills: [{ id: "b1", categoryId: "coffee" }],
  incomes: [],
  plannerLines: [{ id: "l1", categoryIds: ["coffee", "out"] }],
  goals: [],
};
const COUNTS = new Map([["coffee", 34], ["out", 112], ["bets-i", 2]]);

function open(name: string, over: Partial<ComponentProps<typeof CategoryDeleteModal>> = {}) {
  const said = { onClose: vi.fn(), onDelete: vi.fn(async () => {}), onMove: vi.fn(async (plan: CategoryMergePlan) => void plan) };
  render(<CategoryDeleteModal drop={group(name)} groups={GROUPS} sources={SOURCES} stored={SOURCES} counts={COUNTS} {...said} {...over} />);
  return said;
}
const press = (name: string) => userEvent.click(screen.getByRole("button", { name }));

beforeAll(async () => {
  window.matchMedia = ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
  await i18n.changeLanguage("en");
});

describe("CategoryDeleteModal", () => {
  it("says what uses it and offers only those with its side", async () => {
    open("Kafedes");
    const used = screen.getByTestId("category-in-use");
    for (const words of ["34 transactions", "1 bill", "1 Planner line"]) expect(used).toHaveTextContent(words);
    const rows = await offered(screen.getByRole("combobox"));
    expect(rows).toHaveLength(4);
    expect(rows.join("|")).not.toMatch(/Pay|Kafedes/);
  });

  it("asks for one before anything goes", async () => {
    const { onMove, onDelete } = open("Kafedes");
    expectNoErrors();
    await press("Move and delete");
    expect(screen.getByText("Choose where they go.")).toBeInTheDocument();
    expect(onMove).not.toHaveBeenCalled();
    expect(onDelete).not.toHaveBeenCalled();
  });

  it("says what the other will have, and moves every record once", async () => {
    const { onMove, onDelete } = open("Kafedes");
    await pickFrom(screen.getByRole("combobox"), /Eating out/);
    expect(screen.getByTestId("category-move-after")).toHaveTextContent("“Eating out” will have 146 transactions, up from 112. No amount changes. “Kafedes” is deleted for good.");
    await press("Move and delete");
    const plan = onMove.mock.calls[0][0];
    expect(new Set(plan.transactions.map((m) => m.id))).toEqual(new Set(SOURCES.transactions.filter((tx) => tx.categoryId === "coffee").map((tx) => tx.id)));
    expect(plan.bills).toEqual([{ id: "b1", to: "out" }]);
    expect(plan.pairs).toEqual({ coffee: "out" });
    expect(plan.moves.plannerLines).toBe(1);
    expect(plan.deleteIds).toEqual(["coffee"]);
    expect(onDelete).not.toHaveBeenCalled();
  });

  it("nothing uses it: only the question", async () => {
    const { onDelete, onMove } = open("Fun");
    expect(screen.queryByRole("combobox")).toBeNull();
    await press("Delete");
    await waitFor(() => expect(onDelete).toHaveBeenCalledTimes(1));
    expect(onMove).not.toHaveBeenCalled();
  });

  it("one that works both ways has nowhere to go without another that does", () => {
    open("Bets");
    expect(screen.getByTestId("category-in-use")).toHaveTextContent("Make one first.");
    expect(screen.queryByRole("button", { name: "Move and delete" })).toBeNull();
  });

  it("a list still on its way: nothing to press but Cancel", () => {
    open("Kafedes", { sources: null });
    expect(screen.queryByRole("button", { name: /[Dd]elete/ })).toBeNull();
  });
});
