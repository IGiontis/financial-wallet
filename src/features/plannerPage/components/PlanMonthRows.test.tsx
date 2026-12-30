import { describe, it, expect, beforeAll, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import i18n from "../../../i18n";
import PlanMonthRows from "./PlanMonthRows";
import type { PlanPeriod } from "../plannerUtils";

// A row a month: where it ends, what comes in and what goes out, each figure once.

const fmt = (n: number) => `€${n.toFixed(2)}`;
const OPENING = 232.23;
const periods: PlanPeriod[] = [
  { key: "2026-10", start: new Date(2026, 9, 1), income: 1700, outgoing: 764, balance: 1168.23 },
  { key: "2026-11", start: new Date(2026, 10, 1), income: 1400, outgoing: 1345.04, balance: 1223.19 },
];
const figures = (row: HTMLElement) => [...row.textContent!.matchAll(/([+−]?)€([\d.]+)/g)].map(([, sign, n]) => (sign === "−" ? -1 : 1) * Number(n));

beforeAll(async () => {
  await i18n.changeLanguage("en");
});

describe("the rows on screen", () => {
  it("say where each month ends, what comes in and what goes out, each once", () => {
    render(<PlanMonthRows periods={periods} formatCurrency={fmt} locale="en" />);
    expect(screen.getByText("Each month")).toBeInTheDocument();
    const rows = screen.getAllByRole("region");
    expect(rows.map((row) => row.textContent)).toEqual([
      "October 2026 from todayat the end €1168.23Coming in+€1700.00Going out−€764.00",
      "November 2026at the end €1223.19Coming in+€1400.00Going out−€1345.04",
    ]);
    // Second way: from the money there is, each row's two figures land on its end.
    let running = OPENING;
    for (const row of rows) {
      const [end, income, outgoing] = figures(row);
      running = Math.round((running + income + outgoing) * 100) / 100;
      expect(running).toBe(end);
    }
  });

  it("every bar is on one length, so the months compare", () => {
    render(<PlanMonthRows periods={periods} formatCurrency={fmt} locale="en" />);
    const widths = [...document.querySelectorAll<HTMLElement>("[class*=_flowRowIn_], [class*=_flowRowOut_]")].map((bar) => Math.round(parseFloat(bar.style.width)));
    // Of 1.700, the largest: 764, 1.400 and 1.345,04.
    expect(widths).toEqual([100, 45, 82, 79]);
  });

  it("the month under way says what already came and went, apart from what is still to come", () => {
    const soFarSince = vi.fn(() => ({ in: 2550, out: 1180.5 }));
    render(<PlanMonthRows periods={periods} soFarSince={soFarSince} formatCurrency={fmt} locale="en" />);
    const [october, november] = screen.getAllByRole("region");
    expect(october).toHaveTextContent("Already came +€2550.00Already went −€1180.50");
    // The month's own figures are as they were.
    expect(figures(october).slice(0, 3)).toEqual([1168.23, 1700, -764]);
    expect(november).not.toHaveTextContent("Already");
    expect(soFarSince.mock.calls).toEqual([[new Date(2026, 9, 1)]]);
  });

  it("with nothing yet this month says nothing about it", () => {
    render(<PlanMonthRows periods={periods} soFarSince={() => undefined} formatCurrency={fmt} locale="en" />);
    expect(screen.queryByText(/Already/)).toBeNull();
  });

  it("a month that ends under zero says so with a true minus, in red; one with nothing in it keeps both lines", () => {
    render(<PlanMonthRows periods={[{ key: "2026-12", start: new Date(2026, 11, 1), income: 0, outgoing: 60, balance: -60 }]} formatCurrency={fmt} locale="en" />);
    const row = screen.getByRole("region", { name: "December 2026" });
    expect(row).toHaveTextContent("at the end −€60.00");
    expect(screen.getAllByText("−€60.00")[0].closest("strong")).toHaveStyle({ color: "var(--color-expense-text)" });
    expect(row).toHaveTextContent("Coming in€0.00Going out−€60.00");
  });

  it("quarters are called quarters", () => {
    render(<PlanMonthRows periods={[{ key: "2027-Q2", start: new Date(2027, 3, 1), income: 4200, outgoing: 3900, balance: 1500 }]} formatCurrency={fmt} locale="en" />);
    expect(screen.getByText("Each quarter")).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Apr — June 2027" })).toBeInTheDocument();
  });
});
