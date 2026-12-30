import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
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
    const [after, now, before] = [...root.children] as HTMLElement[];
    expect(before).toHaveTextContent(/Tue/);
    expect(now).toHaveTextContent(/Today/);
    expect(now).toHaveTextContent(/16/);
    expect(after).toHaveTextContent(/Thu/);
    expect(after).not.toHaveTextContent(/Today/);
  });

  it("the last day is on top, however the days are given: on screen, to a keyboard and in the order they come in", () => {
    const on = (day: number) => ({ date: new Date(2026, 11, day), leaves: [leaf({ id: `out${day}`, label: `Bill ${day}` }), leaf({ id: `in${day}`, direction: "in", label: `Pay ${day}` })] });
    for (const given of [[3, 16, 31], [31, 16, 3], [16, 31, 3]]) {
      const days = given.map(on);
      const { container, unmount } = render(<MoneyTree days={days} today={today} formatCurrency={String} locale="en" label="Timeline" onOpen={() => {}} />);
      const leaves = [...container.querySelectorAll<HTMLElement>("ul > li")];
      expect(leaves.map((l) => l.querySelector("button")!.textContent!.match(/(Bill|Pay) \d+/)![0])).toEqual(["Pay 31", "Bill 31", "Pay 16", "Bill 16", "Pay 3", "Bill 3"]);
      expect(leaves.map((l) => l.style.getPropertyValue("--i"))).toEqual(["0", "1", "2", "3", "4", "5"]);
      // The page's own list is left as it was.
      expect(days.map((d) => d.date.getDate())).toEqual(given);
      unmount();
    }
  });

  it("is the one tree there is: nothing else draws with its styles", () => {
    const src = join(__dirname, "..", "..");
    const drawn = readdirSync(src, { recursive: true, encoding: "utf8" })
      .filter((file) => /\.(tsx?|css)$/.test(file) && !/\.test\./.test(file) && /(from|import) ["'][^"']*MoneyTree\.module\.css/.test(readFileSync(join(src, file), "utf8")))
      .map((file) => file.replace(/\\/g, "/"));
    expect(drawn).toEqual(["shared/components/MoneyTree.tsx"]);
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
