import { describe, it, expect, vi, beforeAll, beforeEach, afterAll } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import i18n from "../../../i18n";
import { OverviewPage } from "./OverviewPage";
import { computeBillStatus } from "../../bills/billsUtils";
import { computeDebtStatus } from "../../debts/debtsUtils";
import type { Bill, Debt, Transaction } from "../../../shared/types/IndexTypes";
import { readCheckIns, type CheckInReading } from "../../accounts/accountsUtils";
import { monthlyIncome, monthlySalary } from "../../../test/incomes";
import { tileFigure, tileTone } from "../../../test/moneyTile";

// The overview's tabs, on the real page. Each restates figures other pages own, so each is checked against a second route:
// the balance less the bills before pay day, by hand; the position against what was put in; the month's two figures
// against the transactions themselves.

const NOW = new Date(2026, 8, 26, 12); // 26 September

const data = vi.hoisted(() => ({ transactions: [] as Transaction[], bills: [] as unknown[], debts: [] as unknown[], goals: [] as unknown[], readings: [] as unknown[], accounts: [] as unknown[] }));

// The chart is recharts, loaded lazily; what it draws is not what these check,
// and pulling it in slowed the next test past its timeout.
vi.mock("../components/CashFlowChart", () => ({ default: () => <div data-testid="cash-flow-chart" /> }));
vi.mock("../../transactions/hooks/useTransactions", () => ({
  useTransactions: () => ({ data: data.transactions, isLoading: false, isError: false }),
  useCreateTransaction: () => ({ mutate: vi.fn(), mutateAsync: vi.fn() }),
  useCategories: () => ({ data: [{ id: "shop", name: "Groceries", icon: "🛒", type: "expense" }] }),
}));
vi.mock("../../budget/useInvestments", () => ({ useInvestmentGoals: () => ({ data: data.goals, isLoading: false }) }));
vi.mock("../../bills/useBills", () => ({ useBills: () => ({ data: data.bills }), useMarkBillPaid: () => ({ mutate: vi.fn() }) }));
// The account's saved figures: only the salary on «Έσοδα», 1,700 on the 28th. What the page writes back is kept, so a test
// can see that it wrote nothing.
const saved = vi.hoisted(() => new Map<string, unknown>());
const stored = vi.hoisted(() => ({ incomes: [] as unknown[] }));
vi.mock("../../../shared/hooks/useWorkspaceSetting", () => ({
  useWorkspace: () => ({ data: { incomes: stored.incomes }, isSuccess: true, isLoading: false }),
  // The account's copy is here, so nothing it holds is missing (`usePageLoad`).
  useWorkspaceMissing: () => false,
  useWorkspaceSetting: (key: string, initial: unknown) => [key === "incomes" ? stored.incomes : initial, (value: unknown) => saved.set(key, value)],
}));
vi.mock("../../debts/useDebts", () => ({ useDebts: () => ({ data: data.debts }) }));
const opening = vi.hoisted(() => ({ source: undefined as "readings" | undefined }));
vi.mock("../../../shared/hooks/useOpeningBalance", () => ({ useOpeningBalance: () => ({ opening: undefined, anchors: [], source: opening.source, isLoading: false }) }));
vi.mock("../../accounts/useMoneyAccounts", () => ({ useMoneyAccounts: () => ({ accounts: data.accounts, readings: data.readings, latest: data.readings.at(-1), setCheckIns: vi.fn() }) }));
vi.mock("../../../shared/hooks/useCurrencyConverter", () => ({
  useCurrencyConverter: () => ({ format: (n: number) => `€${n.toFixed(2)}`, convert: (n: number) => n, baseCurrency: "EUR", displayCurrency: "EUR" }),
}));

const tx = (id: string, type: "income" | "expense", amount: number, date: Date): Transaction =>
  ({ id, userId: "u", type, amount, categoryId: "c", description: id, date, createdAt: date, updatedAt: date }) as unknown as Transaction;

const bill = (id: string, name: string, amount: number, dueDay: number) =>
  computeBillStatus({ id, userId: "u", name, amount, categoryId: "c", frequency: "monthly", dueDay, isActive: true, anchorDate: new Date(2026, 8, 1), createdAt: new Date(2026, 8, 1), updatedAt: new Date(2026, 8, 1) } as Bill, [], NOW);

const Where = () => <p data-testid="where">{useLocation().search}</p>;
const Went = () => {
  const { pathname, state } = useLocation();
  return <p data-testid="went">{`${pathname} ${JSON.stringify(state)}`}</p>;
};

const renderPage = (at = "/") =>
  render(
    <MemoryRouter initialEntries={[at]}>
      <OverviewPage />
      <Where />
    </MemoryRouter>,
  );

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  await i18n.changeLanguage("en");
});

afterAll(() => vi.useRealTimers());

// The page asks one width of its own: under 1200px «Summary» is the phone's, from there up the grid.
const screenIs = (width: "narrow" | "wide") => {
  window.matchMedia = ((query: string) => ({ matches: width === "narrow" && query === "(max-width: 1199.98px)", media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false })) as unknown as typeof window.matchMedia;
};

beforeEach(() => {
  screenIs("narrow");
  localStorage.removeItem("overview-tab");
  saved.clear();
  stored.incomes = [monthlySalary(1700, 28)];
  // August: 3000 in, 500 out. September so far: 150 in, 309,45 out. Balance 2340,55.
  data.transactions = [
    tx("salary-aug", "income", 3000, new Date(2026, 7, 28)),
    tx("rent-aug", "expense", 500, new Date(2026, 7, 2)),
    tx("gig", "income", 150, new Date(2026, 8, 12)),
    { ...tx("shop", "expense", 309.45, new Date(2026, 8, 14)), categoryId: "shop" } as Transaction,
  ];
  data.bills = [bill("water", "Water", 68.4, 20), bill("phone", "Phone", 25, 30)];
  data.readings = [];
  data.accounts = [];
  opening.source = undefined;
  data.debts = [
    computeDebtStatus({ id: "loan", userId: "u", person: "Nikos", direction: "owed_by_me", label: "Rent loan", amount: 300, date: new Date(2026, 5, 1), dueDate: new Date(2026, 8, 30), createdAt: new Date(2026, 5, 1), updatedAt: new Date(2026, 5, 1) } as Debt, [], NOW),
  ];
});

describe("the overview", () => {
  it("opens on Summary: the pay-day answer and the tiles, and nothing another tab shows", () => {
    renderPage();

    expect(screen.getByRole("tab", { name: /Summary/ })).toHaveAttribute("aria-selected", "true");
    expect(screen.getAllByRole("tab")[0]).toHaveTextContent("Summary");
    const panel = screen.getByRole("tabpanel");
    expect(within(panel).getByText("You make it to payday")).toBeInTheDocument();
    // Something is late here, so the tile goes where it is paid.
    expect(within(panel).getByRole("link", { name: /Bills/ })).toHaveAttribute("href", "/bills/pay");
    // What wants doing is Today's, the month's figures the month's.
    expect(within(panel).queryByText("Water")).toBeNull();
    expect(within(panel).queryByText("In this month")).toBeNull();
  });

  it("puts the tabs first, above every figure", () => {
    renderPage();
    const tabs = screen.getByRole("tablist");
    const answer = screen.getByText("You make it to payday");
    expect(tabs.compareDocumentPosition(answer) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("shows each part on one tab only", async () => {
    renderPage();
    const seen = new Map<string, string>();
    for (const tab of screen.getAllByRole("tab")) {
      await userEvent.click(tab);
      const text = screen.getByRole("tabpanel").textContent ?? "";
      for (const part of ["You make it to payday", "In this month", "Nothing is late", "Needs attention", "Today ·", "Where it went"]) {
        if (!text.includes(part)) continue;
        expect(seen.get(part) ?? tab.textContent).toBe(tab.textContent);
        seen.set(part, tab.textContent ?? "");
      }
    }
  });

  it("shows what wants doing on Today, and on The month where it went, adding up to what went out", async () => {
    renderPage();
    await userEvent.click(screen.getByRole("tab", { name: /To do/ }));
    expect(within(screen.getByRole("tabpanel")).getByText("Water")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("tab", { name: /^Month$/ }));
    const panel = screen.getByRole("tabpanel");
    expect(within(panel).getByText("🛒 Groceries")).toBeInTheDocument();
    // This month only: 150 in, 309,45 out — August does not count.
    expect(within(panel).getByText("€150.00")).toBeInTheDocument();
    // Twice: as what went out, and as the one category it all went on — the
    // two are counted the same way, so they have to agree.
    expect(within(panel).getAllByText("€309.45")).toHaveLength(2);
  });

  it("says on Summary whether the money lasts to pay day — the Planner's figure", async () => {
    renderPage();
    // Second route: 3000 − 500 + 150 − 309,45 = 2340,55 in hand, less the
    // water (20th, late, so owed now) before pay on the 28th; the phone on the 30th is after.
    expect(3000 - 500 + 150 - 309.45 - 68.4).toBeCloseTo(2272.15, 2);
    expect(screen.getByText("€2340.55")).toBeInTheDocument();
    expect(screen.getByText("You make it to payday")).toBeInTheDocument();
    expect(screen.getByText("€2272.15")).toBeInTheDocument();
    expect(screen.getByText("Bills €68.40")).toBeInTheDocument();

    // The month tab keeps the month, and no second answer of its own.
    await userEvent.click(screen.getByRole("tab", { name: /^Month$/ }));
    const panel = screen.getByRole("tabpanel");
    const text = panel.textContent ?? "";
    expect(text.indexOf("In this month")).toBeLessThan(text.lastIndexOf("Water"));
    expect(within(panel).queryByText("€2272.15")).not.toBeInTheDocument();
    expect(within(panel).queryByText("Total income")).not.toBeInTheDocument();
  });

  it("says when it does not last, and where it breaks", () => {
    // 50 in hand, and the late water (68,40) is owed today: 50 − 68,40 = −18,40,
    // the only outgoing before pay on the 28th.
    data.transactions = [tx("little", "income", 50, new Date(2026, 8, 1))];
    renderPage();
    expect(screen.getByText("You don't make it to payday")).toBeInTheDocument();
    expect(50 - 68.4).toBeCloseTo(-18.4, 2);
    // Twice, and the same: the figure, and the receipt's last line under it.
    expect(screen.getAllByText("€-18.40")).toHaveLength(2);
    // Worked out as a receipt, each part named, ending on the figure above it.
    const sum = screen.getByText("You have now").closest("dl") as HTMLElement;
    const rows = within(sum)
      .getAllByRole("term")
      .map((term) => [term.textContent, term.nextElementSibling?.textContent]);
    expect(rows).toEqual([
      ["You have now", "€50.00"],
      ["−Bills", "€68.40"],
      ["=Left", "€-18.40"],
    ]);
    // A second way: the lines add up to the figure.
    expect(50 - 68.4).toBeCloseTo(-18.4, 2);
    expect(screen.getByText(/^Below zero from .*, because of “Water”\.$/)).toBeInTheDocument();
    expect(screen.queryByText(/You need/)).not.toBeInTheDocument();
  });

  it("is for looking: no actions, every row of the list leads to its page", async () => {
    renderPage();
    await userEvent.click(screen.getByRole("tab", { name: /To do/ }));
    const panel = screen.getByRole("tabpanel");
    // Nothing to press on the list itself — paying is done on Πάγια, and so on.
    expect(within(panel).queryAllByRole("button")).toHaveLength(0);
    expect(within(panel).getByRole("link", { name: /Water/ })).toHaveAttribute("href", "/bills/pay");
    expect(within(panel).getByRole("link", { name: /Rent loan/ })).toHaveAttribute("href", "/debts");
    // And no add button of its own.
    expect(screen.queryByRole("button", { name: "New transaction" })).toBeNull();
  });

  it("lists what was written down today", async () => {
    data.transactions = [...data.transactions, { ...tx("Coffee", "expense", 3.4, new Date(2026, 8, 26, 9)), categoryId: "shop" } as Transaction];
    renderPage();
    await userEvent.click(screen.getByRole("tab", { name: /To do/ }));
    const panel = screen.getByRole("tabpanel");
    expect(within(panel).getByText("Today · 1 entry")).toBeInTheDocument();
    expect(within(panel).getByText("Coffee")).toBeInTheDocument();
  });

  it("keeps the period dashboard, with its range picker and chart, in its own tab", async () => {
    renderPage();
    await userEvent.click(screen.getByRole("tab", { name: /Period/ }));

    const panel = screen.getByRole("tabpanel");
    expect(within(panel).getByText("Total income")).toBeInTheDocument();
    expect(within(panel).getByRole("button", { name: "This month" })).toBeInTheDocument();
    // September: 150 in, 309,45 out — the net is on the side of what went out.
    expect(["Total income", "Total expenses", "Net income", "Invested"].map(tileTone)).toEqual(["income", "expense", "expense", undefined]);
    expect(tileFigure("Net income")).toMatch(/159\.45/);
  });

  it("shows the net position: cash less what is owed", async () => {
    renderPage();
    await userEvent.click(screen.getByRole("tab", { name: /Net worth/ }));

    // 2340,55 cash − 300 owed = 2040,55.
    expect(within(screen.getByRole("tabpanel")).getAllByText("€2040.55").length).toBeGreaterThan(0);
  });

  it("links every tile to its page", async () => {
    renderPage();
    await userEvent.click(screen.getByRole("tab", { name: /Summary/ }));

    const hrefs = within(screen.getByRole("tabpanel"))
      .getAllByRole("link")
      .map((a) => a.getAttribute("href"));
    expect(hrefs).toEqual(expect.arrayContaining(["/bills/pay", "/transactions", "/debts", "/goals", "/analytics"]));
  });

  it("only shows: a goal opens on its own page, no window here", async () => {
    const goal = { id: "trip", name: "Trip", goalType: "targeted", targetAmount: 1000, totalSaved: 400, percentageReached: 40, isActive: true, isCompleted: false };
    data.goals = [goal, { ...goal, id: "etf", name: "Fund", goalType: "open_ended", targetAmount: undefined }];
    try {
      for (const [name, went] of [["Trip", '/goals {"goal":"trip"}'], ["Fund", '/investments {"goal":"etf"}']]) {
        const page = render(
          <MemoryRouter>
            <Routes>
              <Route path="/" element={<OverviewPage />} />
              <Route path="*" element={<Went />} />
            </Routes>
          </MemoryRouter>,
        );
        await userEvent.click(screen.getByRole("tab", { name: /Net worth/ }));
        await userEvent.click(await screen.findByRole("button", { name: new RegExp(name) }));
        expect(screen.getByTestId("went")).toHaveTextContent(went);
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
        page.unmount();
      }
    } finally {
      data.goals = [];
    }
  });

  it("remembers the tab last chosen", async () => {
    const first = renderPage();
    await userEvent.click(screen.getByRole("tab", { name: /Net worth/ }));
    first.unmount();

    renderPage();
    expect(screen.getByRole("tab", { name: /Net worth/ })).toHaveAttribute("aria-selected", "true");
  });

  it("keeps the open tab in the address, as every page's tabs do", async () => {
    renderPage();
    expect(screen.getByTestId("where").textContent).toBe("?tab=all");
    await userEvent.click(screen.getByRole("tab", { name: /Net worth/ }));
    expect(screen.getByTestId("where").textContent).toBe("?tab=position");
    expect(screen.getByRole("tabpanel")).toHaveAccessibleName(/Net worth/);
  });

  it("opens the tab the address asks for, over the one remembered, and remembers it", () => {
    localStorage.setItem("overview-tab", JSON.stringify("position"));
    const first = renderPage("/?tab=month");
    expect(screen.getByRole("tab", { name: /^Month$/ })).toHaveAttribute("aria-selected", "true");
    first.unmount();

    // Back from the menu, with no tab in the address: the one last opened.
    renderPage();
    expect(screen.getByRole("tab", { name: /^Month$/ })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByTestId("where").textContent).toBe("?tab=month");
  });

  it("ignores a tab it does not have", () => {
    renderPage("/?tab=nonsense");
    expect(screen.getByRole("tab", { name: /Summary/ })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByTestId("where").textContent).toBe("?tab=all");
  });

  it("says all clear when nothing wants doing", async () => {
    data.bills = [];
    data.debts = [];
    renderPage();
    // One line, on Today.
    await userEvent.click(screen.getByRole("tab", { name: /To do/ }));
    expect(screen.queryByText(/Needs attention/)).not.toBeInTheDocument();

    expect(screen.getByText("Nothing is late or due in the next week.")).toBeInTheDocument();
  });

  it("shows what the bank readings found gone without a record, and links to them", async () => {
    // Read on the 10th and the 20th with the gig and the shop in between:
    // 2,000 + 150 − 309.45 = 1,840.55 expected, 1,800 found.
    const accounts = [{ id: "eb", name: "Eurobank", kind: "bank" as const, main: true }];
    const checkIns = [
      { id: "a", at: new Date(2026, 8, 10, 20).toISOString(), amounts: { eb: 2000 } },
      { id: "b", at: new Date(2026, 8, 20, 20).toISOString(), amounts: { eb: 1800 } },
    ];
    data.readings = readCheckIns(checkIns, accounts, data.transactions) as CheckInReading[];
    data.accounts = accounts;
    expect((data.readings as CheckInReading[])[1].unlogged).toBeCloseTo(1800 - (2000 + 150 - 309.45), 2);

    renderPage();
    // Under the figure, on Summary: how old the reading is and what it found.
    // 20 Sep 20:00 to 26 Sep 12:00 is five whole days and sixteen hours.
    expect(screen.getByText("Banks: 5 days ago")).toBeInTheDocument();
    const found = screen.getByRole("link", { name: /found €40.55 not written down/ });
    expect(found).toHaveAttribute("href", "/accounts");

    await userEvent.click(screen.getByRole("tab", { name: /^Month$/ }));
    const line = within(screen.getByRole("tabpanel")).getByRole("link", { name: /not written down/ });
    expect(line).toHaveTextContent("€40.55");
    expect(line).toHaveAttribute("href", "/accounts");
  });

  it("shows pay the last bank reading may already hold, and points to «Έσοδα» to answer", async () => {
    // Pay is due on the 28th and is not written down. The banks were read on the 20th, on or after the 18th (the earliest it
    // could have come), so it may already be in the money the plan starts from.
    const accounts = [{ id: "eb", name: "Eurobank", kind: "bank" as const, main: true }];
    data.readings = readCheckIns([{ id: "a", at: new Date(2026, 8, 20, 20).toISOString(), amounts: { eb: 1800 } }], accounts, data.transactions) as CheckInReading[];
    data.accounts = accounts;

    renderPage();
    await userEvent.click(screen.getByRole("tab", { name: /To do/ }));
    const panel = screen.getByRole("tabpanel");
    // In «Έσοδα»'s own words, and answered there.
    const row = within(panel).getByRole("link", { name: /Salary: was it already in the bank?/ });
    expect(row).toHaveAttribute("href", "/incomes/record");
    expect(row).toHaveTextContent("Needs an answer");
    expect(row).toHaveTextContent("€1700.00");
    // Nothing is written from the Overview.
    expect(saved.size).toBe(0);
  });

  it("lists a late income as a row to «Έσοδα», and counts it in the answer as the Planner does", async () => {
    // The allowance of the 20th has not come: six days late. The plan holds it
    // on today, so the eve of pay day has it: 2.340,55 + 70 − the water 68,40.
    stored.incomes = [monthlySalary(1700, 28), monthlyIncome("allow", "Allowance", 70, 20)];
    renderPage();
    // The answer on Summary, the row on To do.
    expect(screen.getByText("€2342.15")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("tab", { name: /To do/ }));
    const panel = screen.getByRole("tabpanel");
    const row = within(panel).getByRole("link", { name: /Allowance/ });
    expect(row).toHaveAttribute("href", "/incomes/record");
    expect(row).toHaveTextContent("6 days late");
    expect(row).toHaveTextContent("€70.00");
    expect(2340.55 + 70 - 68.4).toBeCloseTo(2342.15, 2);
    // Still nothing to press.
    expect(within(panel).queryAllByRole("button")).toHaveLength(0);
  });

  it("does not ask when the banks were read before the pay could have come", () => {
    const accounts = [{ id: "eb", name: "Eurobank", kind: "bank" as const, main: true }];
    data.readings = readCheckIns([{ id: "a", at: new Date(2026, 8, 17, 20).toISOString(), amounts: { eb: 1800 } }], accounts, data.transactions) as CheckInReading[];
    data.accounts = accounts;
    renderPage();
    expect(screen.queryByText(/was it already in the bank/)).toBeNull();
  });

  it("shows the debts tile only with a debt open, both sides and what they come to", async () => {
    // Owed 300 to Nikos (the fixture), and 500 lent to Maria: +200 in my favour.
    data.debts = [
      ...data.debts,
      computeDebtStatus({ id: "lent", userId: "u", person: "Maria", direction: "owed_to_me", amount: 500, date: new Date(2026, 7, 1), createdAt: new Date(2026, 7, 1), updatedAt: new Date(2026, 7, 1) } as Debt, [], NOW),
    ];
    const first = renderPage();
    const tile = screen.getByRole("link", { name: /Debts/ });
    expect(tile).toHaveTextContent("+€200.00");
    expect(tile).toHaveTextContent("You owe€300.00");
    expect(tile).toHaveTextContent("Owed to you€500.00");
    expect(500 - 300).toBe(200);
    first.unmount();

    data.debts = [];
    renderPage();
    expect(screen.queryByRole("link", { name: /Debts/ })).toBeNull();
  });
});

// The page waits for the records, not for every list a tile is counted from: a tile whose list has not come yet shows a bar
// until it can say something true.
describe("the tiles while their lists are still coming", () => {
  it("bills not here yet: the Bills tile claims nothing — no «All clear», no figure", () => {
    data.bills = undefined as unknown as unknown[];
    renderPage();
    const tile = screen.getByRole("link", { name: /Bills/ });
    expect(tile).toHaveAttribute("aria-busy", "true");
    expect(tile).not.toHaveTextContent("All clear");
    expect(tile).not.toHaveTextContent("nothing late");
  });

  it("debts not here yet: the net position waits for them, the month's own tiles do not", () => {
    data.debts = undefined as unknown as unknown[];
    renderPage();
    const net = screen.getByRole("link", { name: /Analytics/ });
    expect(net).toHaveAttribute("aria-busy", "true");
    expect(net).not.toHaveTextContent("€");
    // Counted from the records alone: 309,45 out this month, as above.
    const spent = screen.getByRole("link", { name: /Transactions/ });
    expect(spent).not.toHaveAttribute("aria-busy");
    expect(spent).toHaveTextContent("€309.45");
  });

  // «To do» is made from the bills and the debts: never «all clear» before they have come.
  it("To do, with the bills and debts not here yet: a bar, not «all clear»", async () => {
    data.bills = undefined as unknown as unknown[];
    data.debts = undefined as unknown as unknown[];
    stored.incomes = [];
    renderPage();
    await userEvent.click(screen.getByRole("tab", { name: /To do/ }));
    const panel = screen.getByRole("tabpanel");
    expect(within(panel).queryByText("All clear")).toBeNull();
    expect(panel.querySelector("[aria-busy=true]")).not.toBeNull();
  });

  it("To do, once they have come with nothing due: «all clear»", async () => {
    data.bills = [];
    data.debts = [];
    stored.incomes = [];
    renderPage();
    await userEvent.click(screen.getByRole("tab", { name: /To do/ }));
    expect(within(screen.getByRole("tabpanel")).getByText("All clear")).toBeInTheDocument();
  });

  it("once a list is here the tile says what it found", () => {
    data.bills = [];
    renderPage();
    const tile = screen.getByRole("link", { name: /Bills/ });
    expect(tile).not.toHaveAttribute("aria-busy");
    expect(tile).toHaveTextContent("All clear");
  });
});

// The page's day is one reading taken at the day's first look (`useToday`, 12:00 here):
// a record dated later today is still this month's.
describe("a record from later today", () => {
  it("counts in the month's figures", async () => {
    data.transactions = [...data.transactions, { ...tx("dinner", "expense", 40, new Date(2026, 8, 26, 20)), categoryId: "shop" } as Transaction];
    renderPage();
    await userEvent.click(screen.getByRole("tab", { name: /^Month$/ }));
    // By hand: 309,45 + 40 = 349,45 — as what went out, and as its one category.
    expect(within(screen.getByRole("tabpanel")).getAllByText("€349.45")).toHaveLength(2);
  });
});

describe("«Summary» on a wide screen", () => {
  beforeEach(() => screenIs("wide"));

  const accounts = [
    { id: "eb", name: "Eurobank", kind: "bank" as const, main: true },
    { id: "cash", name: "Cash", kind: "cash" as const },
  ];
  /** Two accounts read today, after every record: 1800 and 540,55, the 2340,55 the records come to. */
  const withBanks = () => {
    data.readings = readCheckIns([{ id: "a", at: new Date(2026, 8, 26, 10).toISOString(), amounts: { eb: 1800, cash: 540.55 } }], accounts, data.transactions) as CheckInReading[];
    data.accounts = accounts;
    opening.source = "readings";
  };
  const tile = (name: RegExp) => within(screen.getByRole("tabpanel")).getByRole("link", { name });

  it("leads with three figures, each its other tab's own, in the place of the small tiles", async () => {
    renderPage();
    // By hand: 150 in and 309,45 out in September; 2340,55 in hand less the 300 owed.
    expect(3000 - 500 + 150 - 309.45 - 300).toBeCloseTo(2040.55, 2);
    expect(tile(/In this month/)).toHaveTextContent("€150.00");
    expect(tile(/In this month/)).toHaveAttribute("href", "/incomes");
    expect(tile(/Out this month/)).toHaveTextContent("€309.45");
    expect(tile(/Out this month/)).toHaveAttribute("href", "/transactions");
    // August closed on 3000 − 500 − 300 = 2200: down 159,45 since.
    expect(150 - 309.45).toBeCloseTo(-159.45, 2);
    expect(tile(/Net position/)).toHaveTextContent("€2040.55");
    expect(tile(/Net position/)).toHaveTextContent("▼ €159.45 since the end of August");
    expect(tile(/Net position/)).toHaveAttribute("href", "/analytics");
    expect(within(screen.getByRole("tabpanel")).queryByRole("link", { name: /Investments/ })).toBeNull();

    await userEvent.click(screen.getByRole("tab", { name: /Net worth/ }));
    expect(screen.getByRole("tabpanel")).toHaveTextContent("▼ €159.45 since the end of August");
  });

  it("shows what wants doing and where the money went beside the answer", () => {
    renderPage();
    const panel = screen.getByRole("tabpanel");
    expect(within(panel).getByText("You make it to payday")).toBeInTheDocument();
    expect(within(panel).getByRole("link", { name: /Water/ })).toHaveAttribute("href", "/bills/pay");
    expect(within(panel).getByText("🛒 Groceries")).toBeInTheDocument();
  });

  it("keeps every bank and the cash with its amount in the money card, and the month in the tiles only", () => {
    withBanks();
    const amounts = () =>
      within(screen.getByRole("tabpanel").querySelector("[data-tour=overview-money]") as HTMLElement)
        .getAllByRole("term")
        .map((term) => [term.textContent, term.nextElementSibling?.textContent]);
    const page = renderPage();
    expect(amounts()).toEqual([
      ["Eurobank", "€1800.00"],
      ["Cash", "€540.55"],
    ]);
    expect(screen.queryByText("This month")).toBeNull();
    page.unmount();

    // The phone's card has the same lines, and the month under them.
    screenIs("narrow");
    renderPage();
    expect(amounts()).toEqual([
      ["Eurobank", "€1800.00"],
      ["Cash", "€540.55"],
    ]);
    expect(screen.getByText("This month")).toBeInTheDocument();
  });

  it("has the goals only when there are some", () => {
    const page = renderPage();
    expect(screen.queryByText("Active goals")).toBeNull();
    page.unmount();
    data.goals = [{ id: "trip", name: "Trip", goalType: "targeted", targetAmount: 1000, totalSaved: 400, percentageReached: 40, isActive: true, isCompleted: false }];
    try {
      renderPage();
      expect(screen.getByText("Active goals")).toBeInTheDocument();
      expect(screen.getByRole("progressbar", { name: "Trip" })).toHaveAttribute("aria-valuenow", "40");
      expect(screen.getByRole("button", { name: /Trip/ })).toHaveTextContent("40%");
    } finally {
      data.goals = [];
    }
  });

  it("nothing spent yet: no empty «where it went»", () => {
    data.transactions = data.transactions.filter((record) => record.type === "income" || record.id === "rent-aug");
    renderPage();
    expect(tile(/Out this month/)).toHaveTextContent("€0.00");
    expect(screen.queryByText("Where it went this month")).toBeNull();
  });

  it("while the records are coming every card holds its place, and nothing is claimed", () => {
    data.transactions = undefined as unknown as Transaction[];
    renderPage();
    const panel = screen.getByRole("tabpanel");
    expect(tile(/In this month/)).toHaveAttribute("aria-busy", "true");
    expect(panel).not.toHaveTextContent("€");
    expect(within(panel).queryByText(/All clear|Needs attention/)).toBeNull();
  });

  it("the net position waits for the debts", () => {
    data.debts = undefined as unknown as unknown[];
    renderPage();
    expect(tile(/Net position/)).toHaveAttribute("aria-busy", "true");
    expect(tile(/Out this month/)).toHaveTextContent("€309.45");
  });
});
