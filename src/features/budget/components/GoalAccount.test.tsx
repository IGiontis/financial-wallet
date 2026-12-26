import { beforeAll, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import i18n from "../../../i18n";
import type { InvestmentGoalWithStats, Transaction } from "../../../shared/types/IndexTypes";
import { GoalAccount } from "./GoalAccount";
import { GoalOfDialog } from "./GoalOfDialog";

// 700 put together for a trip, and its account at the end.

const debts = vi.hoisted(() => ({ list: [] as unknown[], loading: false }));
vi.mock("../useGoalLoans", () => ({ useGoalLoans: () => ({ debts: debts.list, loading: debts.loading }) }));
vi.mock("../../../shared/hooks/useCurrencyConverter", () => ({ useCurrencyConverter: () => ({ format: (n: number) => `€${n.toFixed(2)}` }) }));

const day = new Date(2026, 10, 1);
const expense = (id: string, amount: number, fromGoalAmount = amount) => ({ id, userId: "u", type: "expense", amount, categoryId: "travel", description: id, fromGoalId: "trip", fromGoalAmount, date: day, createdAt: day, updatedAt: day }) as Transaction;
/** `left` still in it: the rest of the 700 it paid. */
const trip = (left: number, more: Partial<InvestmentGoalWithStats> = {}) => ({ id: "trip", name: "Trip", totalSaved: left, spentSoFar: Math.round((700 - left) * 100) / 100, ...more }) as InvestmentGoalWithStats;
const said = () => [...document.querySelectorAll("dl > div")].map((row) => [...row.children].map((c) => c.textContent).join(": "));

beforeAll(async () => void (await i18n.changeLanguage("en")));

describe("the account of a goal", () => {
  it("less: 700 − 620,45 = 79,55", () => {
    render(<GoalAccount over goal={trip(79.55)} transactions={[expense("hotel", 410.4), expense("flights", 210.05), { ...expense("other", 50), fromGoalId: "car" }]} />);
    expect(said()).toEqual(["You saved: €700.00", "You spent, 2 expenses: €620.45", "You spent less: €79.55", "Still put aside: €79.55"]);
    expect(screen.queryByText(/The goal did not pay/)).toBeNull();
  });

  it("exactly: no figure to say", () => {
    render(<GoalAccount over goal={trip(0)} transactions={[expense("hotel", 700)]} />);
    expect(said()).toEqual(["You saved: €700.00", "You spent, 1 expense: €700.00", "You spent exactly what you saved"]);
  });

  it("more: 730,20, and the 30,20 came off the card", () => {
    render(<GoalAccount over goal={trip(0)} transactions={[expense("hotel", 500), expense("dinner", 230.2, 200)]} />);
    expect(said().at(-1)).toBe("You spent more: €30.20");
    expect(screen.getByText(/The goal did not pay €30\.20/)).toBeInTheDocument();
  });

  it("less in all, though a card paid part of one while someone else held the rest", () => {
    // 300 of 350 from the goal, 400 still with whoever holds it: 700 − 350.
    render(<GoalAccount over goal={trip(400)} transactions={[expense("hotel", 350, 300)]} />);
    expect(said().slice(-2)).toEqual(["You spent less: €350.00", "Still put aside: €400.00"]);
    expect(screen.getByText(/The goal did not pay €50\.00/)).toBeInTheDocument();
  });

  it("what a friend paid was saved and spent alike: 700 + 160 of each side", () => {
    const covered = { totalCovered: 160, covered: [{ person: "Keki", amount: 160, debtIds: ["d1"] }] } as unknown as Partial<InvestmentGoalWithStats>;
    render(<GoalAccount over goal={trip(0, { totalSaved: 160, spentSoFar: 700, ...covered })} transactions={[expense("hotel", 700)]} />);
    expect(said()).toEqual(["You saved: €700.00", "Paid for you: Keki: €160.00", "Total: €860.00", "You spent, 2 expenses: €860.00", "You spent exactly what you saved"]);
  });

  it("some of his loan paid back: 60 are the user's, 100 still his; the lines come to the same total", () => {
    debts.list = [{ id: "d1", amount: 160, paid: 60, remaining: 100 }];
    const covered = { totalCovered: 160, covered: [{ person: "Keki", amount: 160, debtIds: ["d1"] }] };
    render(<GoalAccount goal={trip(114, { totalSaved: 274, spentSoFar: 0, ...covered })} transactions={[]} />);
    // 114 + 60 + 100 = 274, and no word of how it ended.
    expect(said()).toEqual(["You saved: €114.00", "You have paid back so far of a loan for it: €60.00", "Paid for you: Keki: €100.00", "Total: €274.00", "Still put aside: €114.00"]);
  });

  it("until his debt has come, says others paid and names no one", () => {
    Object.assign(debts, { list: [], loading: true });
    const covered = { totalCovered: 160, covered: [{ person: "Keki", amount: 160, debtIds: ["d1"] }] };
    render(<GoalAccount goal={trip(114, { totalSaved: 274, spentSoFar: 0, ...covered })} transactions={[]} />);
    expect(said()).toEqual(["You saved: €114.00", "Others paid for you: €160.00", "Total: €274.00", "Still put aside: €114.00"]);
    debts.loading = false;
  });

  it("not ending, but a card paid part of an expense: said too, or the lines would not add up", () => {
    // 100 of the hotel's 150 from the goal, then 200 more saved: 300 − 150 + the card's 50 = 200.
    render(<GoalAccount goal={trip(200, { spentSoFar: 100 })} transactions={[expense("hotel", 150, 100)]} />);
    expect(said()).toEqual(["You saved: €300.00", "You spent, 1 expense: €150.00", "Still put aside: €200.00"]);
    expect(screen.getByText(/The goal did not pay €50\.00/)).toBeInTheDocument();
  });
});

it("the head of a goal's dialog: its icon, its name and the line it is given", () => {
  render(<GoalOfDialog goal={{ name: "Trip", icon: undefined }}>€500.00 left</GoalOfDialog>);
  expect(screen.getByText("Trip").parentElement).toHaveTextContent("Trip€500.00 left");
  expect(screen.getByText("🎯")).toHaveAttribute("aria-hidden");
});
