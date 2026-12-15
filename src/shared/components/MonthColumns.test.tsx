import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import "../../i18n";
import { MonthColumns, type MonthColumn } from "./MonthColumns";

// R74 (owner, 2026-12-15): the dearest month red and the cheapest green on «Πάγια»; on «Έσοδα» the other
// way round — and each said in words under the chart, never by the colour alone (rule 14).

const month = (m: number, total: number): MonthColumn => ({ start: new Date(2027, m, 1), total, title: `M${m + 1} — ${total}` });
const fmt = (n: number) => `€${n}`;
const costs = { high: { tone: "expense" as const, word: "Dearest" }, low: { tone: "income" as const, word: "Cheapest" } };

describe("the highest and the lowest month", () => {
  it("marks the highest and the lowest, by name and in words", () => {
    render(<MonthColumns months={[month(0, 581), month(1, 560), month(7, 653), month(8, 600)]} formatCurrency={fmt} label="Year" onOpen={() => {}} marks={costs} />);
    expect(screen.getByRole("button", { name: "M8 — 653 · Dearest" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "M2 — 560 · Cheapest" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "M1 — 581" })).toBeInTheDocument();
    expect(screen.getByText("Dearest: M8 — 653")).toBeInTheDocument();
    expect(screen.getByText("Cheapest: M2 — 560")).toBeInTheDocument();
  });

  it("takes the first of equals, and marks nothing when every month is the same", () => {
    const { unmount } = render(<MonthColumns months={[month(0, 500), month(1, 700), month(2, 700), month(3, 500)]} formatCurrency={fmt} label="Year" onOpen={() => {}} marks={costs} />);
    expect(screen.getByRole("button", { name: "M2 — 700 · Dearest" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "M1 — 500 · Cheapest" })).toBeInTheDocument();
    unmount();
    render(<MonthColumns months={[month(0, 500), month(1, 500)]} formatCurrency={fmt} label="Year" onOpen={() => {}} marks={costs} />);
    expect(screen.queryByText(/Dearest|Cheapest/)).toBeNull();
  });

  it("marks nothing where the page asks for no marks", () => {
    render(<MonthColumns months={[month(0, 100), month(1, 900)]} formatCurrency={fmt} label="Year" onOpen={() => {}} />);
    expect(screen.getByRole("button", { name: "M2 — 900" })).toBeInTheDocument();
  });
});
