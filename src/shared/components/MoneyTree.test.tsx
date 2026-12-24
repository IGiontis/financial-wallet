import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18n from "../../i18n";
import { MoneyTree, type TreeDay, type TreeLeaf } from "./MoneyTree";

const today = new Date(2026, 11, 16, 14, 30);
const leaf = (over: Partial<TreeLeaf>): TreeLeaf => ({ id: "x", direction: "out", label: "Rent", amount: 550, ...over });
const oneDay = (...leaves: TreeLeaf[]): TreeDay[] => [{ date: new Date(2026, 11, 16), leaves }];

function tree(days: TreeDay[], onOpen?: (id: string) => void) {
  render(<MoneyTree days={days} today={today} formatCurrency={(n) => `€${n.toFixed(2)}`} locale="en" label="Timeline" onOpen={onOpen} />);
  return screen.getByRole("list", { name: "Timeline" });
}
/** The two sides of the first day: money in on the left, money out on the right. */
const sides = (root: HTMLElement) => within(root.querySelector("li")!).getAllByRole("list");

beforeEach(async () => {
  await i18n.changeLanguage("en");
});

describe("MoneyTree", () => {
  it("money in hangs on the left with a plus, money out on the right with a minus, and both say it in words", () => {
    const [left, right] = sides(tree(oneDay(leaf({ id: "a" }), leaf({ id: "b", direction: "in", label: "Salary", amount: 1400 }))));
    expect(left).toHaveTextContent("Salary+€1400.00 Money in");
    expect(left).not.toHaveTextContent("Rent");
    expect(right).toHaveTextContent("Rent−€550.00 Money out");
    expect(right).not.toHaveTextContent("Salary");
  });

  it("a tree of one kind keeps its side", () => {
    const [left, right] = sides(tree(oneDay(leaf({ id: "a" }), leaf({ id: "b", label: "Power" }))));
    expect(within(left).queryAllByRole("listitem")).toHaveLength(0);
    expect(within(right).getAllByRole("listitem")).toHaveLength(2);
  });

  it("a move between pockets has no sign and is called neither in nor out", () => {
    const root = tree(oneDay(leaf({ label: "To savings", amount: 100, neutral: true })));
    expect(root).toHaveTextContent("To savings€100.00");
    expect(root).not.toHaveTextContent(/[+−]|Money (in|out)/);
  });

  it("a figure that is a guess says so", () => {
    expect(tree(oneDay(leaf({ approximate: true })))).toHaveTextContent("−≈€550.00");
  });

  it("a state is said in words and in how long; without one, the note stands there", () => {
    const root = tree(oneDay(leaf({ id: "a", state: { kind: "coming", word: "Coming", extra: "in 3 days" }, note: "Housing" }), leaf({ id: "b", label: "Power", note: "Utilities" })));
    expect(within(root).getByTitle("Coming · in 3 days")).toHaveTextContent("Coming · in 3 days");
    expect(root).not.toHaveTextContent("Housing");
    expect(root).toHaveTextContent("Utilities");
  });

  it("every day has its date, and today is called today", () => {
    const root = tree([
      { date: new Date(2026, 11, 15), leaves: [leaf({ id: "a" })] },
      { date: new Date(2026, 11, 16), leaves: [leaf({ id: "b" })] },
      { date: new Date(2026, 11, 17), leaves: [leaf({ id: "c" })] },
    ]);
    const [before, now, after] = [...root.children] as HTMLElement[];
    expect(before).toHaveTextContent(/Tue/);
    expect(now).toHaveTextContent(/Today/);
    expect(now).toHaveTextContent(/16/);
    expect(after).toHaveTextContent(/Thu/);
    expect(after).not.toHaveTextContent(/Today/);
  });

  it("a leaf opens what it stands for, and is no button where there is nothing to open", async () => {
    const onOpen = vi.fn();
    tree(oneDay(leaf({ id: "bill-1" }), leaf({ id: "bill-2", label: "Power" })), onOpen);
    await userEvent.click(screen.getByRole("button", { name: /Power/ }));
    expect(onOpen).toHaveBeenCalledExactlyOnceWith("bill-2");
  });

  it("without onOpen the leaves are only read", () => {
    tree(oneDay(leaf({})));
    expect(screen.queryByRole("button")).toBeNull();
  });
});
