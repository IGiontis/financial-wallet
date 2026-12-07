import { describe, it, expect, beforeAll } from "vitest";
import { render, screen, within } from "@testing-library/react";
import i18n from "../../i18n";
import CategoryBillsModal from "./CategoryBillsModal";
import ActiveBillsModal from "./ActiveBillsModal";
import { computeBillStatus } from "./billsUtils";
import type { Bill } from "../../shared/types/IndexTypes";

// R09 (owner, 2026-12-07, option Α): «10,07 €/μήνα» was shown for a 10,99 €
// subscription off for one month of the year — 11 charges ÷ 12 months. One bill
// now says what it really costs when it is charged; a total spread over the year
// says it is an average («avg … / mo»).

const NOW = new Date(2026, 11, 7);
const fmt = (n: number) => `€${n.toFixed(2)}`;

const makeBill = (overrides: Partial<Bill> = {}): Bill =>
  ({
    id: "b1",
    userId: "u1",
    name: "Music",
    amount: 10.99,
    categoryId: "c1",
    frequency: "monthly",
    dueDay: 5,
    isActive: true,
    anchorDate: new Date(2025, 0, 1),
    createdAt: new Date(2025, 0, 1),
    updatedAt: new Date(2025, 0, 1),
    ...overrides,
  }) as Bill;

// Off for March 2027 only: eleven of the next twelve months are charged.
const music = computeBillStatus(makeBill({ pause: { from: "2027-03", to: "2027-03" } }), [], NOW);
// Every three months: one charge covers three months.
const insurance = computeBillStatus(makeBill({ id: "b2", name: "Insurance", amount: 90, frequency: "monthly", intervalCount: 3 }), [], NOW);

beforeAll(async () => {
  await i18n.changeLanguage("en");
});

describe("a bill's own figure is what it costs when it is charged", () => {
  it("the year's average is 11 × 10,99 ÷ 12 — kept for totals, never shown as the bill's month", () => {
    // By hand: eleven charges of 10,99 in twelve months.
    expect(music.monthlyEquivalent).toBeCloseTo((11 * 10.99) / 12, 10);
    expect(fmt(music.monthlyEquivalent)).toBe("€10.07");
  });

  it("lists a monthly bill at its charge and a less frequent one at its share, named so", () => {
    render(<CategoryBillsModal label="Subscriptions" bills={[music, insurance]} yearlyAmount={0} formatCurrency={fmt} onClose={() => {}} onOpenBill={() => {}} />);
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText("€10.99 / mo")).toBeInTheDocument();
    expect(within(dialog).queryByText(/10\.07/)).toBeNull();
    // 90 every three months: 30 a month, called a share. Second route: 90 ÷ 3.
    expect(within(dialog).getByText(`≈ ${fmt(90 / 3)}/mo spread`)).toBeInTheDocument();
  });

  it("calls a group's monthly total an average, since it holds the months off", () => {
    render(<ActiveBillsModal isOpen bills={[music]} formatCurrency={fmt} onClose={() => {}} onOpenBill={() => {}} />);
    expect(screen.getByText("avg €10.07 / mo")).toBeInTheDocument();
  });
});
