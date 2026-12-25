import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18n from "../../../i18n";
import { checkChanges, checkRows, checkText } from "../../../test/formCheck";
import { GoalCheck } from "./GoalCheck";

vi.mock("../../../shared/hooks/useCurrencyConverter", () => ({ useCurrencyConverter: () => ({ format: (n: number) => `€${n.toFixed(2)}` }) }));
vi.mock("../../transactions/hooks/useTransactions", () => ({ useCategories: () => ({ data: [{ id: "fun", name: "Skiing", type: "expense", icon: "⛷️" }] }) }));

type Props = Parameters<typeof GoalCheck>[0];
const ski: Props["values"] = { categoryId: "fun", name: "Ski trip", icon: "🎿", color: "#378ADD", targetAmount: 600, targetPeriod: "", deadline: "2026-05-31", planFrom: "", notes: "" } as unknown as Props["values"];

const onGo = vi.fn();
const show = (values: Partial<Props["values"]>, over: Partial<Props> = {}) =>
  render(<GoalCheck values={{ ...ski, ...values }} kindLabel="Goal" isTargeted isGoal onGo={onGo} {...over} />);

beforeAll(async () => {
  await i18n.changeLanguage("en");
});
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(2025, 11, 25) });
  onGo.mockClear();
});
afterEach(() => vi.useRealTimers());

describe("a goal's check", () => {
  it("a new goal: its target, the day, and what it asks for each month", async () => {
    show({});
    expect(checkText()).toMatch(/^🎿Ski tripGoal€600\.00by .*31 May 2026/);
    expect(checkRows()).toEqual([
      ["⛷️ Skiing", "What for"],
      // December to May are 6 months: 600 / 6.
      [expect.stringMatching(/^By .*31 May 2026$/), "You put in €100.00 a month"],
    ]);
    expect(screen.getByText("Without parts or notes.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /^By / }));
    expect(onGo).toHaveBeenCalledWith("target");
  });

  it("one that starts later says from when, not a pace worked out from today", () => {
    show({ planFrom: "2026-03-01" });
    expect(checkText()).not.toContain("a month");
    expect(checkRows()[1][1]).toContain("1 Mar 2026");
  });

  it("the parts are listed with their ranges", () => {
    show({ parts: [{ id: "a", label: "Hotel", min: 300, max: 400 }, { id: "b", label: "Pass", min: 200, max: 200 }] as unknown as Props["values"]["parts"] });
    expect(checkRows().at(-1)![1]).toBe("Hotel €300.00–€400.00\nPass €200.00");
  });

  it("an investment repeats its target and is asked neither what for nor a deadline", () => {
    show({ targetPeriod: "monthly", deadline: "", categoryId: "" } as Partial<Props["values"]>, { isGoal: false, kindLabel: "ETF", paused: true });
    expect(checkText()).toContain("€600.00every month");
    expect(checkRows().map(([title]) => title)).toEqual(["Every month", "Paused"]);
    expect(screen.getByText("Without notes.")).toBeInTheDocument();
  });

  it("an edit lists exactly what differs; a colour has no name, so it is only said that it changed", () => {
    const stored = { ...ski };
    show({ name: "Ski week", targetAmount: "750", color: "#D85A30", categoryId: "" } as unknown as Partial<Props["values"]>, { stored });
    expect(checkChanges()).toEqual([
      ["What for", "⛷️ Skiing", "empty"],
      [expect.any(String), "Ski trip", "Ski week"],
      [expect.any(String), "€600.00", "€750.00"],
      [expect.any(String), undefined, "changed"],
    ]);
    expect(checkText()).toContain("Without a category, parts, or notes.");
  });
});
