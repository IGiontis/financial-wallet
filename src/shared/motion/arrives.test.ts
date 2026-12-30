import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

// [motion:arrival]: on every page the charts are drawn and the figures of its cards count up.
const SRC = join(__dirname, "..", "..");
const read = (file: string) => readFileSync(join(SRC, file), "utf8");
const sources = readdirSync(SRC, { recursive: true })
  .map((file) => String(file).replace(/\\/g, "/"))
  .filter((file) => file.endsWith(".tsx") && !file.endsWith(".test.tsx") && !/^features\/(kit|tour|welcome)\//.test(file));

/** Files whose amounts rightly stand still, each with why. */
const STILL: Record<string, string> = {
  "features/accounts/CheckInModal.tsx": "a form",
  "features/accounts/DeleteAccountModal.tsx": "a question before a delete",
  "features/accounts/GapRecordSheet.tsx": "a form",
  "features/accounts/ReviewCard.tsx": "a form's check",
  "features/analytics/components/CategoryTrendCard.tsx": "the rows of the category picker's window",
  "features/bills/ActiveBillsModal.tsx": "a list's rows",
  "features/bills/BillAlertPopup.tsx": "the reminder's rows: it is read and closed",
  "features/bills/BillDetailModal.tsx": "a sentence",
  "features/bills/ClearBillModal.tsx": "a form",
  "features/bills/SettleOverdueModal.tsx": "a form",
  "features/budget/ContributionWizard.tsx": "a button of a form",
  "features/budget/components/GoalHistory.tsx": "a list's rows",
  "features/budget/components/GoalPartsPay.tsx": "a form",
  "features/business/ClosingWizard.tsx": "a form",
  "features/calendar/CalendarPage.tsx": "a list's rows",
  "features/debts/DebtPayments.tsx": "a list's rows",
  "features/debts/DebtWhatIf.tsx": "it follows the slider",
  "features/debts/RateExplainer.tsx": "a table",
  "features/incomes/components/IncomeMonthSheet.tsx": "a list's rows and their sum",
  "features/incomes/components/ThisTimeSheet.tsx": "a sentence",
  "features/plannerPage/components/BalanceScrub.tsx": "it follows the finger",
  "features/plannerPage/components/BalanceSheet.tsx": "a list's rows",
  "features/plannerPage/components/LineSpendSheet.tsx": "a list's rows",
  "features/plannerPage/components/MonthFlowSheet.tsx": "a list's rows and their sum",
  "shared/components/MoneyTree.tsx": "a list's rows",
};

/** The one amount of a file that stands still while its cards count: a record's row, a day's heading, a sum written out. */
const STILL_HERE: Record<string, string[]> = {
  "features/accounts/AccountSheet.tsx": ["{formatCurrency(Math.abs(signed(tx) || tx.amount))}"],
  "features/accounts/AccountsPage.tsx": ["{formatCurrency(r.total)}"],
  "features/bills/BillMonthTimeline.tsx": ["{formatCurrency(Math.abs(event.amount))}"],
  "features/bills/MonthBreakdownModal.tsx": ["{formatCurrency(item.amount)}"],
  "features/bills/RunwaySheet.tsx": ["{formatCurrency(item.amount)}"],
  "features/incomes/components/IncomeMonthCard.tsx": ["{formatCurrency(part.amount)}"],
  "features/incomes/components/IncomeYearCard.tsx": ["{formatCurrency(year.total)}"],
  "features/plannerPage/components/PlanRowSheet.tsx": ["{signed(d.amount)}"],
  "features/plannerPage/components/PlannerTimeline.tsx": ["{formatCurrency(Math.abs(event.amount))}", "{formatCurrency(Math.abs(occurrence.amount))}"],
  "features/transactions/components/DayGroups.tsx": ["{formatCurrency(Math.abs(net))}"],
  "features/transactions/components/LedgerCategoryModal.tsx": ["{formatCurrency(r.amount)}"],
  "features/transactions/components/MobileSummary.tsx": ["{formatCurrency(Math.abs(net))}"],
  "features/transactions/components/SliceTransactionsModal.tsx": ["{formatCurrency(Math.abs(tx.amount))}"],
  "features/transactions/components/TransactionCard.tsx": ["{formatCurrency(tx.amount)}"],
  "features/transactions/components/TransactionTableRow.tsx": ["{formatCurrency(tx.amount)}"],
  "features/transactions/pages/LedgerPage.tsx": ["{signed(amount)}", "{signed(r.running)}", "{format(day.in)}", "{format(day.out)}"],
};

/** The expression that opens at `from`, to its closing brace. */
function braced(text: string, from: number): string {
  let depth = 0;
  for (let i = from; i < text.length; i++) {
    if (text[i] === "{") depth++;
    if (text[i] === "}" && --depth === 0) return text.slice(from, i + 1);
  }
  return text.slice(from);
}

/** Every amount written straight into the page, outside a RollingFigure. */
function bareAmounts(text: string): string[] {
  return [...text.matchAll(/\{(?:formatCurrency|signed|format|money)\(/g)]
    .filter((m) => !/(?:[=$]|<RollingFigure>\s*)$/.test(text.slice(0, m.index)))
    .map((m) => braced(text, m.index))
    .filter((expression) => expression.endsWith(")}"));
}

describe("every page arrives", () => {
  it("they are inside the one PageArrival, round the layout's outlet", () => {
    expect(read("features/layout/MainLayout.tsx")).toMatch(/<PageArrival [^>]*>\s*<Outlet \/>\s*<\/PageArrival>/);
    expect(sources.filter((file) => /<ArrivalContext/.test(read(file))).sort()).toEqual(["shared/motion/PageArrival.tsx", "shared/motion/StandStill.tsx", "shared/motion/StepSlide.tsx"]);
  });

  it("every Recharts bar and line is drawn by useDrawnChart", () => {
    const charts = sources.filter((file) => /from "recharts"/.test(read(file)) && /<(Bar|Line|Area)\s/.test(read(file)));
    expect(charts.length).toBeGreaterThan(5);
    const count = (file: string, what: RegExp) => [...read(file).matchAll(what)].length;
    expect(charts.filter((file) => count(file, /<(Bar|Line|Area)\s/g) !== count(file, /\{\.\.\.arriving\}/g))).toEqual([]);
    expect(charts.filter((file) => !/<ResponsiveContainer ref=\{box\}/.test(read(file)))).toEqual([]);
  });

  it("every bar whose length is a figure, and every line and ring, is drawn by useGrow", () => {
    const drawn = sources.filter((file) => /\b(width|height): *(`\$\{[^`]*%`|`\$\{.*\}%`)|<Progress\s|<polyline|strokeDashoffset/.test(read(file)));
    expect(drawn.length).toBeGreaterThan(20);
    expect(drawn.filter((file) => !/useGrow\("/.test(read(file)))).toEqual([]);
  });

  it("no amount of a card, a tile or a heading is written bare", () => {
    const bare = sources
      .filter((file) => !(file in STILL))
      .flatMap((file) => bareAmounts(read(file)).filter((amount) => !STILL_HERE[file]?.includes(amount)).map((amount) => `${file} :: ${amount}`));
    expect(bare).toEqual([]);
  });

  it("the lists of what stands still hold nothing that is gone", () => {
    expect(Object.keys(STILL).filter((file) => !sources.includes(file) || bareAmounts(read(file)).length === 0)).toEqual([]);
    expect(Object.entries(STILL_HERE).flatMap(([file, amounts]) => amounts.filter((amount) => !read(file).includes(amount)).map((amount) => `${file} :: ${amount}`))).toEqual([]);
  });
});
