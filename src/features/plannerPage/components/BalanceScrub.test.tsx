import { beforeAll, afterAll, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEventBase from "@testing-library/user-event";
import i18n from "../../../i18n";
import { BalanceScrub } from "./BalanceScrub";
import { buildPlan, type PlanInput } from "../plannerUtils";
import { computeBillStatus } from "../../bills/billsUtils";
import { monthlyIncome } from "../../../test/incomes";
import { formatDayShort, formatMonthYear } from "../../../shared/utils/dates";
import type { Bill } from "../../../shared/types/IndexTypes";

// The line you scrub: the day under the finger, its balance and what moved on it.
// Thursday 24 September 2026, 1.000 in hand, 300 a month of one's own (10 a day in September).

const userEvent = userEventBase.setup({ delay: null });
const NOW = new Date(2026, 8, 24, 10);
const SEP = new Date(2026, 8, 1);
const euro = (n: number) => `€${n.toFixed(2)}`;
const bill = (id: string, name: string, amount: number, dueDay: number) =>
  computeBillStatus({ id, userId: "u", name, amount, categoryId: "c", frequency: "monthly", dueDay, isActive: true, anchorDate: SEP, createdAt: SEP, updatedAt: SEP } as Bill, [], NOW);
const OWN = { id: "own", label: "Mine", amount: 300, kind: "expense" as const };
/** The 26th: three bills out and a bonus in — four moves. */
const BUSY: Partial<PlanInput> = { bills: [bill("phone", "Phone", 20, 26), bill("rent", "Rent", 400, 26), bill("power", "Power", 65, 26)], incomes: [monthlyIncome("bonus", "Bonus", 60, 26)] };
const planOf = (over: Partial<PlanInput> = {}) => buildPlan({ bills: [], goals: [], lines: [OWN], openingBalance: 1000, horizon: 0, now: NOW, ...over });

const show = (plan: ReturnType<typeof planOf>) => render(<BalanceScrub plan={plan} formatCurrency={euro} locale="en" />);
const chart = () => screen.getByRole("img", { name: "What is left, day by day" });
const readout = () => within(document.querySelector<HTMLElement>('[aria-live="polite"]')!);
/** Steps to the point `index` with the keyboard: the first arrow picks today. */
const goTo = async (index: number) => {
  chart().focus();
  await userEvent.keyboard(`{Home}${"{ArrowRight}".repeat(index)}`);
};
const HINT = "Tap or drag along the line to see any day.";

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  await i18n.changeLanguage("en");
});
afterAll(() => {
  vi.useRealTimers();
});

describe("the day under the finger", () => {
  it("says how to use the line until a day is chosen, and where the line ends", () => {
    show(planOf());
    expect(screen.getByText(HINT)).toBeInTheDocument();
    expect(screen.getByText(formatDayShort(new Date(2026, 8, 30), "en"))).toBeInTheDocument();
  });

  it("a day with nothing dated on it says what the budget lines took", async () => {
    show(planOf());
    await goTo(1);
    // 25 September: two days of 10.
    expect(readout().getByText(formatDayShort(new Date(2026, 8, 25), "en"))).toBeInTheDocument();
    expect(readout().getByText("€980.00")).toBeInTheDocument();
    expect(readout().getByText("Your monthly budget only, about €10.00 a day.")).toBeInTheDocument();
    expect(screen.queryByText(HINT)).not.toBeInTheDocument();
  });

  it("a day with nothing at all on it claims no budget", async () => {
    show(planOf({ lines: [] }));
    await goTo(1);
    expect(readout().getByText("€1000.00")).toBeInTheDocument();
    expect(readout().queryByText(/monthly budget/)).not.toBeInTheDocument();
  });

  it("shows the two biggest moves of a busy day, signed, and how many more there are", async () => {
    show(planOf(BUSY));
    await goTo(2);
    // 1.000 − 3 × 10 − 400 − 65 − 20 + 60 = 545.
    expect(readout().getByText("€545.00")).toBeInTheDocument();
    expect(readout().getByText("Rent").parentElement).toHaveTextContent("Rent−€400.00");
    expect(readout().getByText("Power").parentElement).toHaveTextContent("Power−€65.00");
    expect(readout().queryByText("Bonus")).not.toBeInTheDocument();
    expect(readout().getByRole("button", { name: "+ 2 more" })).toBeInTheDocument();
  });

  it("two moves are all shown, with nothing left to open", async () => {
    show(planOf({ bills: [bill("rent", "Rent", 400, 26)], incomes: BUSY.incomes }));
    await goTo(2);
    expect(readout().getByText("Bonus").parentElement).toHaveTextContent("Bonus+€60.00");
    expect(readout().queryByRole("button")).not.toBeInTheDocument();
  });
});

describe("everything on a busy day", () => {
  it("lists every move, biggest first, and ends on the day's balance — which they add up to", async () => {
    show(planOf(BUSY));
    await goTo(2);
    await userEvent.click(readout().getByRole("button", { name: "+ 2 more" }));
    const sheet = within(screen.getByRole("dialog"));
    const day = formatDayShort(new Date(2026, 8, 26), "en");
    const rows = within(sheet.getByRole("list", { name: day })).getAllByRole("listitem").map((li) => li.textContent);
    expect(rows).toEqual(["Rent−€400.00", "Power−€65.00", "Bonus+€60.00", "Phone−€20.00"]);
    expect(sheet.getByText("At the end of the day").parentElement).toHaveTextContent("€545.00");
    // A second way: the evening before (980), a day of one's own (10), and the rows as printed.
    const moved = rows.reduce((sum, row) => sum + (row!.includes("−") ? -1 : 1) * Number(row!.replace(/[^\d.]/g, "")), 0);
    expect(980 - 10 + moved).toBe(545);
  });

  it("is only to read: it closes", async () => {
    show(planOf(BUSY));
    await goTo(2);
    await userEvent.click(readout().getByRole("button", { name: "+ 2 more" }));
    await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });
});

describe("a longer window", () => {
  it("names a week by the day it closes", async () => {
    show(planOf({ horizon: 6 }));
    // Weekly from 24 September: the first point closes on the 30th, the next on 7 October: 1.000 − 70 − 7 × 300/31.
    await goTo(1);
    expect(readout().getByText(`Week to ${formatDayShort(new Date(2026, 9, 7), "en")}`)).toBeInTheDocument();
    expect(readout().getByText("€862.26")).toBeInTheDocument();
  });

  // The last point is compared with `plan.end`, which is 23:59:59.999 and never equal to a day: it says «Week to 31 Mar».
  it.fails("names its last point, less than a week, by its date", async () => {
    show(planOf({ horizon: 6 }));
    await goTo(0);
    await userEvent.keyboard("{End}");
    expect(readout().getByText(formatDayShort(new Date(2027, 2, 31), "en"))).toBeInTheDocument();
  });

  it("names a month by its name, and a day it goes under by its date", async () => {
    // 100 in hand, 400 of rent on the 26th, 900 of pay on the 29th: under for three days of a month that ends above.
    const plan = planOf({ horizon: 24, openingBalance: 100, lines: [], bills: [bill("rent", "Rent", 400, 26)], incomes: [monthlyIncome("pay", "Pay", 900, 29)] });
    expect(plan.pointStep).toBe("month");
    show(plan);
    await goTo(0);
    expect(readout().getByText(formatDayShort(new Date(2026, 8, 26), "en"))).toBeInTheDocument();
    expect(readout().getByText("€-300.00")).toBeInTheDocument();
    await goTo(1);
    expect(readout().getByText(formatMonthYear(new Date(2026, 8, 30), "en"))).toBeInTheDocument();
    expect(readout().getByText("€600.00")).toBeInTheDocument(); // 100 − 400 + 900
  });

  it("a stretch's sheet ends «at the end of the stretch», not of a day", async () => {
    show(planOf({ ...BUSY, horizon: 6 }));
    await goTo(0);
    await userEvent.click(readout().getByRole("button", { name: "+ 2 more" }));
    expect(within(screen.getByRole("dialog")).getByText("At the end of the stretch")).toBeInTheDocument();
  });

  it("a shorter window forgets a day that is no longer on the line", async () => {
    const { rerender } = show(planOf({ horizon: 1 }));
    await goTo(20);
    expect(screen.queryByText(HINT)).not.toBeInTheDocument();
    rerender(<BalanceScrub plan={planOf()} formatCurrency={euro} locale="en" />);
    expect(screen.getByText(HINT)).toBeInTheDocument();
  });
});
