import { describe, it, expect, vi, beforeAll } from "vitest";
import { render, screen } from "@testing-library/react";
import i18n from "../../../i18n";
import { CashFlowCard } from "./CashFlowCard";
import type { Transaction } from "../../../shared/types/IndexTypes";

// R67: on «Στατιστικά» `now` is the app's one reading of the day (`useToday`),
// taken at its first look — 09:00 here. Over one month the card counts weeks up
// to `now`; a record written at 23:00 the same day is still this week's.

vi.mock("../../overview/components/CashFlowChart", () => ({ default: () => null }));
vi.mock("../../../shared/hooks/useNarrowScreen", () => ({ useNarrowScreen: () => false }));

let n = 0;
const spent = (amount: number, date: Date): Transaction =>
  ({ id: `t${++n}`, userId: "u", type: "expense", categoryId: "food", amount, description: "", date, createdAt: date, updatedAt: date }) as Transaction;

beforeAll(async () => {
  await i18n.changeLanguage("en");
});

describe("«Cash flow» over one month", () => {
  it("counts a record written at 23:00 when the day was read at 09:00", () => {
    const reading = new Date(2026, 10, 10, 9);
    // 50 on the 3rd, 30 at 23:00 on the 10th — today.
    const records = [spent(50, new Date(2026, 10, 3)), spent(30, new Date(2026, 10, 10, 23))];
    render(<CashFlowCard transactions={records} from={new Date(2026, 10, 1)} now={reading} single formatCurrency={(v) => `€${v.toFixed(2)}`} noData="nothing" />);
    // Left: nothing in, 50 + 30 out.
    expect(screen.getByText(/80\.00/)).toBeInTheDocument();
    expect(screen.queryByText(/50\.00/)).toBeNull();
    expect(50 + 30).toBe(80);
  });
});
