import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEventBase from "@testing-library/user-event";
import i18n from "../../../i18n";
import { PlannerTimeline } from "./PlannerTimeline";
import { buildPlan, type PlanInput } from "../plannerUtils";
import { planMonths } from "../payCycles";
import type { MoneySoFar } from "../planMonthView";
import type { OccurrenceOverride } from "../plannerActuals";
import { computeBillStatus } from "../../bills/billsUtils";
import { incomeOccurrenceKey } from "../../incomes/incomesUtils";
import { SALARY_ID, monthlyIncome, monthlySalary, undatedIncome } from "../../../test/incomes";
import { dateFormat, formatDayShort, formatWeekdayDay } from "../../../shared/utils/dates";
import type { Bill } from "../../../shared/types/IndexTypes";

// «Months»: a box a month, and its every move on a tap.
// Thursday 24 September 2026: 1.000 in hand, pay of 1.450 on the 30th, rent of 400 on the 28th, 300 a month of one's own.

const userEvent = userEventBase.setup({ delay: null });
const NOW = new Date(2026, 8, 24, 10);
const SEP = new Date(2026, 8, 1);
const euro = (n: number) => `€${n.toFixed(2)}`;
const short = (month: number, date: number, year = 2026) => formatDayShort(new Date(year, month, date), "en");
const billOf = (over: Partial<Bill>) => computeBillStatus({ id: "rent", userId: "u", name: "Rent", amount: 400, categoryId: "c", frequency: "monthly", dueDay: 28, isActive: true, anchorDate: SEP, createdAt: SEP, updatedAt: SEP, ...over } as Bill, [], NOW);
const OWN = { id: "own", label: "Mine", amount: 300, kind: "expense" as const };
const salaryKey = (day: string) => incomeOccurrenceKey(SALARY_ID, day);

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  await i18n.changeLanguage("en");
});
afterAll(() => {
  vi.useRealTimers();
});

function open(over: Partial<PlanInput> = {}, overrides: Record<string, OccurrenceOverride> = {}, tappable = true, soFar?: MoneySoFar) {
  const bills = over.bills ?? [billOf({})];
  const plan = buildPlan({ goals: [], lines: [OWN], incomes: [monthlySalary(1450, 30, { start: "2026-09" })], openingBalance: 1000, horizon: 3, now: NOW, actuals: { transactions: [], debts: [], overrides }, ...over, bills });
  const onOccurrence = vi.fn();
  render(
    <PlannerTimeline
      months={planMonths(plan)}
      bills={bills}
      breakingEvent={plan.breakingEvent}
      formatCurrency={euro}
      dateFmt={dateFormat("dayShort", "en")}
      locale="en"
      today={NOW}
      soFar={soFar}
      settled={plan.occurrences.filter((o) => o.status === "received" || o.status === "skipped")}
      onOccurrence={tappable ? onOccurrence : undefined}
    />,
  );
  return { plan, onOccurrence };
}
const months = () => screen.getAllByRole("button", { name: /: ends on .*, details$/ });
const openMonth = async (name: string) => {
  await userEvent.click(screen.getByRole("button", { name: new RegExp(`^${name}(, from today)?: ends on`) }));
  return within(screen.getByRole("dialog"));
};
type Sheet = ReturnType<typeof within>;
/** The sheet's rows, from what the month starts with to what it ends on: date, name with its notes, amount. */
const rowsOf = (sheet: Sheet) => [...sheet.getByText("Every move").parentElement!.querySelectorAll("[class*=_eventRow_]")].map((row) => [...row.children].map((cell) => cell.textContent!));
const value = (text: string) => (text.startsWith("−") ? -1 : 1) * Number(text.replace("€", "").replace(/[+−]/, ""));
/** The lock beside a bill with no days of grace, in words. */
const STRICT = "Must be paid on the day — no grace period";
const cents = (n: number) => Math.round(n * 100) / 100;

describe("a box a month", () => {
  it("says where each ends, and the last where the plan does", () => {
    const { plan } = open();
    expect(months().map((b) => b.getAttribute("aria-label"))).toEqual([
      "September 2026, from today: ends on €1980.00, coming in +€1450.00, going out −€470.00, details", // 1.000 + 1.450 − 400 − 7 × 10
      "October 2026: ends on €2730.00, coming in +€1450.00, going out −€700.00, details", // and + 1.450 − 400 − 300 a month
      "November 2026: ends on €3480.00, coming in +€1450.00, going out −€700.00, details",
      "December 2026: ends on €4230.00, coming in +€1450.00, going out −€700.00, details",
    ]);
    expect(plan.endingBalance).toBe(4230);
  });

  it("shows what came, what went and what is left at its end", () => {
    open();
    expect([...months()[1].children].map((el) => el.textContent)).toEqual(["October", "€2730.00", "+€1450.00−€700.00", "at the end", ""]);
    expect(1980 + 1450 - 700).toBe(2730);
  });

  it("the month under way counts from today, and says beside it what already came and went", async () => {
    open({}, {}, true, { in: 2550, out: 1180.5 });
    const [september, october] = months();
    expect(september).toHaveTextContent("September from today");
    expect(september).toHaveTextContent("Already came +€2550.00Already went −€1180.50");
    expect(september).toHaveAccessibleDescription(/Already came \+€2550\.00/);
    // Not in its figures: 1.000 + 1.450 − 400 − 7 × 10, as without it.
    expect(september).toHaveTextContent("€1980.00");
    expect(october).not.toHaveTextContent(/Already|from today/);

    expect((await openMonth("September 2026")).getByText("It is already in the money you have.")).toBeInTheDocument();
  });

  it("another year's month carries its year", () => {
    open({ horizon: 4 });
    const row = months().at(-1)!;
    expect(row).toHaveTextContent(/^January 2027/);
    expect(months()[0]).not.toHaveTextContent("2026");
  });

  it("a year and a quarter shows whole; two years fold after thirteen, the rest a tap away", async () => {
    open({ horizon: 24 });
    // September 2026 to September 2028: 25.
    expect(months()).toHaveLength(13);
    await userEvent.click(screen.getByRole("button", { name: "+ 12 more" }));
    expect(months()).toHaveLength(25);
    expect(screen.queryByRole("button", { name: /^\+/ })).not.toBeInTheDocument();
  });

  it("sixteen months are not folded", () => {
    open({ horizon: 15 });
    expect(months()).toHaveLength(16);
  });
});

describe("a month opened", () => {
  it("every move in order of its day, from what it starts with to what it ends on", async () => {
    open();
    const sheet = await openMonth("October 2026");
    const rows = rowsOf(sheet);
    expect(rows).toEqual([
      [short(9, 1), "From the month before", "€1980.00"],
      [short(9, 28), `Rent${STRICT}`, "−€400.00"],
      [short(9, 30), "Salary", "+€1450.00"],
      ["—", "Mine, through the month", "−€300.00"],
      [short(9, 31), "Month ends on", "€2730.00"],
    ]);
    expect(rows.slice(0, -1).reduce((sum, row) => sum + value(row[2]), 0)).toBe(2730);
    // The three figures over it: what came, what went, where it ends.
    expect(sheet.getByText("Coming in").nextElementSibling).toHaveTextContent("+€1450.00");
    expect(sheet.getByText("Going out").nextElementSibling).toHaveTextContent("−€700.00");
    // 1.980 − 400 − 29 days of 300/31 = 1.299,35.
    expect(sheet.getByText(`The evening before pay (${formatWeekdayDay(new Date(2026, 9, 29), "en")}): €1299.35`)).toBeInTheDocument();
    expect(cents(1980 - 400 - (29 * 300) / 31)).toBe(1299.35);
  });

  it("this one starts from the money there is today", async () => {
    open();
    expect(rowsOf(await openMonth("September 2026"))[0]).toEqual([short(8, 24), "Money you have today", "€1000.00"]);
  });

  it("other money in counts beside the pay, a little a day on a line of its own", async () => {
    open({ bills: [], incomes: [monthlySalary(1450, 30, { start: "2026-09" }), monthlyIncome("tips", "Tips", 60.5, 5, { start: "2026-10" }), undatedIncome("spread", "Odd jobs", 200, { start: "2026-10" })] });
    const sheet = await openMonth("October 2026");
    expect(sheet.getByText("Coming in").nextElementSibling).toHaveTextContent("+€1710.50"); // 1.450 + 60,50 + 200
    const rows = rowsOf(sheet);
    expect(rows.find((row) => row[1] === "Coming in, through the month")).toEqual(["—", "Coming in, through the month", "+€200.00"]);
    // From September's 2.380 (1.000 + 1.450 − 70): + 1.710,50 − 300.
    expect(rows.at(-1)![2]).toBe("€3790.50");
    expect(cents(rows.slice(0, -1).reduce((sum, row) => sum + value(row[2]), 0))).toBe(3790.5);
  });

  it("with no pay in it has no evening before pay", async () => {
    open({ incomes: [] });
    const sheet = await openMonth("October 2026");
    expect(sheet.queryByText(/The evening before pay/)).not.toBeInTheDocument();
    expect(sheet.getByText("Coming in").nextElementSibling).toHaveTextContent(/^€0\.00$/);
  });

  it("closes", async () => {
    open();
    const sheet = await openMonth("October 2026");
    await userEvent.click(sheet.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("a salary opens its own time; a bill does not", async () => {
    const { onOccurrence } = open();
    const sheet = await openMonth("October 2026");
    expect(sheet.getByText("Tap a salary, instalment or one-off to say what happened this time.")).toBeInTheDocument();
    expect(sheet.queryByRole("button", { name: /Rent/ })).not.toBeInTheDocument();
    await userEvent.click(sheet.getByRole("button", { name: /Salary/ }));
    expect(onOccurrence).toHaveBeenCalledExactlyOnceWith(salaryKey("2026-10-30"));
  });

  it("where nothing can be said, nothing is offered to tap", async () => {
    open({}, {}, false);
    const sheet = await openMonth("October 2026");
    expect(sheet.queryByRole("button", { name: /Salary/ })).not.toBeInTheDocument();
    expect(sheet.queryByText(/^Tap a salary/)).not.toBeInTheDocument();
  });

  // Income with no day (200 a month) beside a line of 100, over 7 of 30 days: +46,67 − 23,33 from 1.000 is
  // 1.023,34, and the month ends on 1.023,33: the cent is on the budget lines' row, and in what goes out.
  it("the rows add up to the last one, to the cent", async () => {
    open({ bills: [], incomes: [undatedIncome("spread", "Odd jobs", 200)], lines: [{ ...OWN, amount: 100 }] });
    const rows = rowsOf(await openMonth("September 2026"));
    expect(rows.at(-1)![2]).toBe("€1023.33");
    expect(cents(rows.slice(0, -1).reduce((sum, row) => sum + value(row[2]), 0))).toBe(1023.33);
  });
});

describe("what a payment says about itself", () => {
  it("one that can wait names the last day; a strict one is marked", async () => {
    open({ bills: [billOf({ graceDays: 10 }), billOf({ id: "tv", name: "TV", amount: 9, dueDay: 27 })] });
    const sheet = await openMonth("September 2026");
    expect(sheet.getByText(`can wait to ${short(9, 8)} · 10 days of grace`)).toBeInTheDocument();
    expect(sheet.getByText("TV")).toHaveTextContent(STRICT);
    expect(sheet.getByText("Rent")).not.toHaveTextContent(STRICT);
  });

  it("a bill whose day has gone is due now", async () => {
    open({ bills: [billOf({ dueDay: 20 })] });
    expect(rowsOf(await openMonth("September 2026"))[1]).toEqual(["now", `Rent${STRICT}4 days late · was due ${short(8, 20)}`, "−€400.00"]);
  });

  it("a bill two periods behind is there twice, each late from its last day of grace, with no word of waiting", async () => {
    const AUG = new Date(2026, 7, 1);
    open({ bills: [billOf({ dueDay: 10, graceDays: 5, anchorDate: AUG, createdAt: AUG } as Partial<Bill>)] });
    const late = rowsOf(await openMonth("September 2026")).filter((row) => row[1].startsWith("Rent"));
    const days = (month: number) => Math.round((new Date(2026, 8, NOW.getDate()).getTime() - new Date(2026, month, 15).getTime()) / 86_400_000);
    expect(late).toEqual([7, 8].map((month) => ["now", `Rent${days(month)} days late · was due ${short(month, 15)}`, "−€400.00"]));
  });

  it("pay that is late is held on now, saying by how much", async () => {
    open({ incomes: [monthlySalary(1450, 20, { start: "2026-09" })] }, { [salaryKey("2026-09-20")]: { state: "waiting" } });
    expect(rowsOf(await openMonth("September 2026"))[1]).toEqual(["now", `Salary4 days late · was due ${short(8, 20)}`, "+€1450.00"]);
  });

  it("pay moved to another month is there, saying from when", async () => {
    open({}, { [salaryKey("2026-09-30")]: { date: "2026-10-02" } });
    const rows = rowsOf(await openMonth("October 2026"));
    expect(rows[1]).toEqual([short(9, 2), `Salarymoved from ${short(8, 30)}`, "+€1450.00"]);
    expect(rows[0][2]).toBe("€530.00"); // September without it: 1.000 − 400 − 70
  });
});

describe("what already happened", () => {
  const openDone = async () => {
    await userEvent.click(screen.getByRole("button", { name: /^Already happened/ }));
    return within(screen.getByRole("dialog"));
  };

  it("is one line with how many, and none when there is nothing", () => {
    open();
    expect(screen.queryByText("Already happened")).not.toBeInTheDocument();
  });

  it("says when each came, what it was in the end if it differed, and what is not coming", async () => {
    const { onOccurrence } = open(
      { incomes: [monthlySalary(1450, 30, { start: "2026-09" }), monthlyIncome("tips", "Tips", 60, 26, { start: "2026-09" })] },
      { [salaryKey("2026-09-30")]: { state: "received", date: "2026-09-22", amount: 1440 }, [incomeOccurrenceKey("tips", "2026-09-26")]: { state: "skipped" } },
    );
    expect(screen.getByRole("button", { name: /^Already happened/ })).toHaveTextContent("2");
    const sheet = await openDone();
    const salary = sheet.getByRole("button", { name: /Salary/ });
    expect(salary).toHaveTextContent(`${short(8, 30)}Salary✓ came ${short(8, 22)} · €1440.00 in the end+€1450.00`);
    expect(sheet.getByRole("button", { name: /Tips/ })).toHaveTextContent(`${short(8, 26)}Tipsnot this time+€60.00`);
    await userEvent.click(salary);
    expect(onOccurrence).toHaveBeenCalledExactlyOnceWith(salaryKey("2026-09-30"));
  });

  it("one that came as expected says no other amount", async () => {
    open({}, { [salaryKey("2026-09-30")]: { state: "received", date: "2026-09-22", amount: 1450 } });
    expect((await openDone()).queryByText(/in the end/)).not.toBeInTheDocument();
  });
});
