import { describe, it, expect, vi, beforeAll } from "vitest";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEventBase from "@testing-library/user-event";
import i18n from "../../i18n";
import { CategoryMergeModal } from "./CategoryMergeModal";
import { groupCategories } from "../../shared/utils/categoryNames";
import { expectNoErrors } from "../../test/noEarlyErrors";
import { offered, pickFrom } from "../../test/selectField";
import type { Category } from "../../shared/types/IndexTypes";
import type { ComponentProps } from "react";

// One category made part of another: which one, then what moves — counted —
// before anything is done.

const userEvent = userEventBase.setup({ delay: null });
const cat = (id: string, name: string, type: "income" | "expense", icon: string, isDefault = false) => ({ id, name, type, icon, isDefault, userId: isDefault ? null : "u" }) as Category;
const GROUPS = groupCategories([
  cat("bets-x", "Bets", "expense", "🎲"),
  cat("bets-i", "Bets", "income", "🎲"),
  cat("games-x", "Games night", "expense", "🎮"),
  cat("games-i", "Games night", "income", "🎮"),
  cat("betz-x", "Betz", "expense", "🃏"),
  cat("betz-i", "Betz", "income", "🃏"),
  cat("rent", "Rent", "expense", "🏠", true),
  cat("food", "Food", "expense", "🍞"),
]);
const group = (name: string) => GROUPS.find((g) => g.name === name)!;

// Four of these are Bets': three spent, one won. Two are Games night's already.
const SOURCES = {
  transactions: [
    { id: "t1", categoryId: "bets-x" },
    { id: "t2", categoryId: "bets-x" },
    { id: "t3", categoryId: "bets-x" },
    { id: "t4", categoryId: "bets-i" },
    { id: "t5", categoryId: "games-x" },
    { id: "t6", categoryId: "games-i" },
    { id: "t7", categoryId: null },
  ],
  bills: [{ id: "b1", categoryId: "bets-x" }, { id: "b2", categoryId: "rent" }],
  incomes: [{ id: "i1", categoryId: "rent" }],
  plannerLines: [{ id: "l1", categoryIds: ["bets-x", "games-x"] }, { id: "l2", categoryIds: ["food"] }],
  goals: [{ id: "g1", categoryId: "bets-x" }, { id: "g2", categoryId: "bets-x" }, { id: "g3", categoryId: "food" }],
};
const COUNTS = new Map([["bets-x", 3], ["bets-i", 1], ["games-x", 1], ["games-i", 1]]);

function open(props: Partial<ComponentProps<typeof CategoryMergeModal>> = {}) {
  const said = { onClose: vi.fn(), onMerge: vi.fn(async (plan: unknown) => void plan) };
  render(<CategoryMergeModal drop={group("Bets")} groups={GROUPS} sources={SOURCES} counts={COUNTS} {...said} {...props} />);
  return said;
}
const field = () => screen.getByRole("combobox");
const press = (name: string | RegExp) => userEvent.click(screen.getByRole("button", { name }));

beforeAll(async () => {
  window.matchMedia = ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
  await i18n.changeLanguage("en");
});

describe("which one it goes into", () => {
  it("offers only those with both its sides, the likely one first, each with its records", async () => {
    open();
    expect(screen.getByText(/Make “🎲 Bets” one with:/)).toBeInTheDocument();
    const rows = await offered(field());
    expect(rows).toHaveLength(3);
    expect(rows[0]).toContain("Choose…");
    expect(rows[1]).toMatch(/Betz.*0 transactions/);
    // One spent and one won.
    expect(rows[2]).toMatch(/Games night.*2 transactions/);
  });

  it("asks for one before going on, and says so", async () => {
    const { onMerge } = open();
    expectNoErrors();
    await press(/Next/);
    expect(field()).toBeInvalid();
    expect(screen.getByText("Choose which one to merge it with.")).toBeInTheDocument();
    expect(screen.queryByTestId("category-merge-review")).not.toBeInTheDocument();
    await pickFrom(field(), /Games night/);
    await press(/Next/);
    expect(screen.getByTestId("category-merge-review")).toBeInTheDocument();
    expect(onMerge).not.toHaveBeenCalled();
  });

  it("with nowhere to go it says why, and there is no Next", () => {
    open({ groups: [group("Bets"), group("Rent"), group("Food")] });
    expect(screen.getByText("There is no other category with the same sides (expense/income) to merge “🎲 Bets” into.")).toBeInTheDocument();
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Next/ })).toBeDisabled();
  });
});

describe("what it says will happen, and what it does", () => {
  it("counts what moves of each kind, naming none that has nothing, and hands over exactly that", async () => {
    const { onMerge } = open();
    await pickFrom(field(), /Games night/);
    await press(/Next/);
    const review = screen.getByTestId("category-merge-review");
    expect(review).toHaveTextContent("«🎲 Bets» → «🎮 Games night»");
    expect(within(review).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["4 transactions", "1 bill", "1 Planner line", "2 goals"]);
    expect(review).toHaveTextContent("Then the category “🎲 Bets” is deleted.");

    await press("Merge");
    expect(onMerge).toHaveBeenCalledTimes(1);
    expect(onMerge.mock.calls[0][0]).toMatchObject({
      // Spent stays spent, won stays won.
      transactions: [{ id: "t1", to: "games-x" }, { id: "t2", to: "games-x" }, { id: "t3", to: "games-x" }, { id: "t4", to: "games-i" }],
      bills: [{ id: "b1", to: "games-x" }],
      goals: [{ id: "g1", to: "games-x" }, { id: "g2", to: "games-x" }],
      incomes: null,
      plannerLines: [{ id: "l1", categoryIds: ["games-x"] }, { id: "l2", categoryIds: ["food"] }],
      deleteIds: ["bets-x", "bets-i"],
    });
  });

  it("a category nothing uses says that no transaction changes", async () => {
    open({ drop: group("Betz"), into: group("Bets") });
    await press(/Next/);
    const review = screen.getByTestId("category-merge-review");
    expect(review).toHaveTextContent("No transaction changes.");
    expect(within(review).queryByRole("listitem")).not.toBeInTheDocument();
  });

  it("chosen from the likely duplicates it is filled in, and Back lets one change it", async () => {
    const { onMerge } = open({ into: group("Games night") });
    expect(field()).toHaveTextContent("Games night");
    await press(/Next/);
    await press(/Back/);
    await pickFrom(field(), /Betz/);
    await press(/Next/);
    expect(screen.getByTestId("category-merge-review")).toHaveTextContent("«🎲 Bets» → «🃏 Betz»");
    expect(onMerge).not.toHaveBeenCalled();
  });

  it("offline the merge waits, and says why", async () => {
    open({ into: group("Games night"), locked: true, lockReason: "waits for a connection" });
    await press(/Next/);
    expect(screen.getByRole("button", { name: "Merge" })).toBeDisabled();
    expect(screen.getByTestId("category-merge-review")).toHaveTextContent("waits for a connection");
  });

  it("runs once; until it answers there is no way out, and after a failure it is still there to try again", async () => {
    let refuse!: () => void;
    const onMerge = vi.fn(() => new Promise((_, reject) => (refuse = () => reject(new Error("refused")))));
    const { onClose } = open({ into: group("Games night"), onMerge });
    await press(/Next/);
    await userEvent.dblClick(screen.getByRole("button", { name: "Merge" }));
    expect(onMerge).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Saving..." })).toBeDisabled();
    expect(screen.getByRole("button", { name: /Back/ })).toBeDisabled();
    await userEvent.keyboard("{Escape}");
    expect(onClose).not.toHaveBeenCalled();
    await act(async () => refuse());
    await waitFor(() => expect(screen.getByRole("button", { name: "Merge" })).toBeEnabled());
    await press("Merge");
    expect(onMerge).toHaveBeenCalledTimes(2);
  });

  it("Cancel merges nothing", async () => {
    const { onClose, onMerge } = open();
    await press("Cancel");
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onMerge).not.toHaveBeenCalled();
  });
});
