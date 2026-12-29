import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import { act, render, screen } from "@testing-library/react";
import i18n from "../../i18n";
import { CushionCard } from "./CushionCard";
import type { DebtWithStatus } from "../../shared/types/IndexTypes";

// The cushion reads the app's one day (`useToday`): left open overnight, the months left move on with the calendar.

// 600 still owed, due in February 2027, no bills.
const DEBT = { id: "d1", userId: "u", direction: "owed_by_me", isSettled: false, amount: 600, remaining: 600, paid: 0, payments: [], dueDate: new Date(2027, 1, 15) } as unknown as DebtWithStatus;

vi.mock("../bills/useBills", () => ({ useBills: () => ({ data: [] }) }));
vi.mock("../debts/useDebts", () => ({ useDebts: () => ({ data: [DEBT] }) }));

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  await i18n.changeLanguage("en");
});
afterAll(() => vi.useRealTimers());

describe("the cushion left open overnight", () => {
  it("spreads the debt over one month fewer once November has come", () => {
    vi.setSystemTime(new Date(2026, 9, 31, 23)); // 31 October, late
    render(<CushionCard available={300} formatCurrency={(n) => `€${n.toFixed(2)}`} />);
    // October → February is five months, this one counted: 600 / 5 = 120 a month; 300 lasts 2.5 of them.
    expect(screen.getByText(/are €120\.00 a month/)).toBeInTheDocument();
    expect(screen.getByText("Lasts 2.5 months")).toBeInTheDocument();
    expect(screen.getByRole("progressbar", { name: "Safety cushion" })).toBeInTheDocument();
    act(() => {
      vi.setSystemTime(new Date(2026, 10, 1, 8)); // 1 November, the next morning
      document.dispatchEvent(new Event("visibilitychange"));
    });
    // November → February is four: 600 / 4 = 150; 300 lasts 2 of them.
    expect(screen.getByText(/are €150\.00 a month/)).toBeInTheDocument();
    expect(screen.getByText("Lasts 2 months")).toBeInTheDocument();
    expect([600 / 5, 300 / 120, 600 / 4, 300 / 150]).toEqual([120, 2.5, 150, 2]);
  });
});
