import { describe, it, expect, beforeAll } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { ReactNode } from "react";
import i18n from "../../../i18n";
import { markPending } from "../../../shared/utils/pendingRecords";
import type { NetWorthPoint } from "../../analytics/netWorthUtils";
import type { IncomeStatus } from "../../incomes/incomesUtils";
import type { ResolvedOccurrence } from "../../plannerPage/plannerActuals";
import type { Category, Transaction } from "../../../shared/types/IndexTypes";
import { positionParts, type AttentionItem } from "../overviewTabs";
import { AttentionList, MonthInOut, PositionPanel, SpendingPanel, TileGrid, TodayPanel } from "./OverviewTabs";
import { Panel } from "./Panel";

// The Overview's panels, each by itself: what it says, where it leads, and that its parts come to its total.

const NOW = new Date(2026, 8, 26, 12); // Saturday 26 September
const money = (n: number) => `€${n.toFixed(2)}`;
const show = (panel: ReactNode) => render(<MemoryRouter>{panel}</MemoryRouter>);
/** The words in an element; a skeleton's bars hold an invisible character. */
const words = (el: Element) => el.textContent?.replace(/\u200c/g, "").trim();
const links = () => screen.getAllByRole("link").map((a) => [words(a), a.getAttribute("href")]);
/** A list of names and figures, as printed. */
const lines = (list: HTMLElement) => within(list).getAllByRole("term").map((dt) => [dt.textContent, dt.nextElementSibling?.textContent]);
const figure = (text: string | null | undefined) => Number(text?.replace(/[^\d.-]/g, ""));

beforeAll(async () => {
  await i18n.changeLanguage("en");
});

describe("what needs you", () => {
  const water: AttentionItem = { kind: "bill", id: "water", name: "Water", amount: 68.4, days: -6, late: true };
  const phone: AttentionItem = { kind: "bill", id: "phone", name: "Phone", amount: 25, days: 0, late: false };
  const loan: AttentionItem = { kind: "debt", id: "loan", name: "Rent loan", amount: 300, days: 1, late: false };
  const income = (key: string, state: IncomeStatus["state"], expected: number, lateDays?: number) => ({ key, state, expected, lateDays }) as IncomeStatus;
  const occurrence = (label: string, amount: number, date: Date) => ({ key: label, label, amount, date }) as ResolvedOccurrence;

  it("each a way to the page that answers it, incomes first", () => {
    show(
      <AttentionList
        now={NOW}
        formatCurrency={money}
        items={[water, phone, loan]}
        incomes={[
          { status: income("rent", "late", 400, 3), name: "Rent" },
          { status: income("pay", "ask", 1700), name: "Salary" },
        ]}
        late={[occurrence("Instalment", -120, new Date(2026, 8, 25))]}
        unconfirmed={[occurrence("Sale", 200, new Date(2026, 8, 20))]}
      />,
    );
    expect(screen.getByText("Needs attention · 7")).toBeInTheDocument();
    expect(links()).toEqual([
      ["Rent€400.003 days late", "/incomes/record"],
      ["Salary: was it already in the bank?€1700.00Needs an answer", "/incomes/record"],
      ["“Sale” of 20 Sep wasn’t found in your transactions — has it come already?€200.00Needs an answer", "/planner"],
      ["Instalment€120.001 day late", "/planner"],
      ["Water€68.406 days late", "/bills/pay"],
      ["Phone€25.00due today", "/bills/pay"],
      ["Rent loan€300.00due in 1 day", "/debts"],
    ]);
  });

  it("a bill past its day with grace days left says how many are left, not when it falls due", () => {
    const power: AttentionItem = { kind: "bill", id: "power", name: "Power", amount: 80, days: 14, late: false, grace: true };
    show(<AttentionList now={NOW} formatCurrency={money} items={[power, { ...power, id: "gas", name: "Gas", days: 1 }, { ...power, id: "net", name: "Net", days: 0 }]} />);
    expect(links().map(([text]) => text)).toEqual(["Power€80.0014 days left", "Gas€80.001 day left", "Net€80.00last day"]);
  });

  it("one being paid right now leads nowhere until that has landed", () => {
    show(<AttentionList now={NOW} formatCurrency={money} items={[water, loan]} />);
    const row = () => screen.getByRole("link", { name: /Water/ });
    let landed = () => {};
    act(() => {
      landed = markPending([["bills", "water"]], "save");
    });
    expect(row()).toHaveAttribute("aria-disabled", "true");
    expect(row()).toHaveAttribute("tabindex", "-1");
    // `false`: the click was held back.
    expect(fireEvent.click(row())).toBe(false);
    expect(screen.getByRole("link", { name: /Rent loan/ })).not.toHaveAttribute("aria-disabled");
    act(() => landed());
    expect(row()).not.toHaveAttribute("aria-disabled");
  });

  it("nothing: says so — but not before the lists have come", () => {
    const { rerender, container } = show(<AttentionList now={NOW} formatCurrency={money} items={[]} pending />);
    expect(screen.queryByText("All clear")).toBeNull();
    expect(container.querySelector("[aria-busy=true]")).not.toBeNull();
    rerender(
      <MemoryRouter>
        <AttentionList now={NOW} formatCurrency={money} items={[]} />
      </MemoryRouter>,
    );
    expect(screen.getByText("All clear")).toBeInTheDocument();
    expect(screen.getByText("Nothing is late or due in the next week.")).toBeInTheDocument();
  });

  it("with something to say already, it does not wait for the rest", () => {
    show(<AttentionList now={NOW} formatCurrency={money} items={[water]} pending />);
    expect(screen.getByText("Needs attention · 1")).toBeInTheDocument();
  });
});

describe("written down today", () => {
  const categories = [{ id: "food", name: "Σουβλάκια", icon: "🥙", type: "expense" }] as Category[];
  const tx = (id: string, day: number, hour: number, amount: number, over: Partial<Transaction> = {}) => {
    const at = new Date(2026, 8, day, hour);
    return { id, userId: "u", type: "expense", amount, categoryId: "food", description: id, date: at, createdAt: at, updatedAt: at, ...over } as Transaction;
  };
  const panel = (transactions: Transaction[]) => show(<TodayPanel transactions={transactions} categories={categories} now={NOW} formatCurrency={money} />);
  const rows = () => screen.queryAllByRole("listitem").map((li) => li.textContent);

  it("the newest first, what was spent beside the title, and yesterday's last", () => {
    panel([tx("Coffee", 26, 8, 2.1), tx("Lunch", 26, 11, 9.4), tx("Gift", 26, 10, 50, { type: "income" }), tx("Bread", 25, 9, 1.2), tx("Cinema", 25, 21, 8)]);
    expect(screen.getByText("Today · 3 entries")).toBeInTheDocument();
    expect(rows()).toEqual(["🥙LunchΣουβλάκια€9.40", "🥙GiftΣουβλάκια+€50.00", "🥙CoffeeΣουβλάκια€2.10"]);
    // 2.10 + 9.40; the gift came in.
    expect(screen.getByText("€11.50")).toBeInTheDocument();
    expect(screen.getByText("Yesterday · Cinema · €8.00")).toBeInTheDocument();
  });

  it("a move between one's own cards is one row and no spending", () => {
    panel([tx("Out", 26, 9, 100, { transferId: "m", transferPart: "out" }), tx("In", 26, 9, 100, { type: "income", transferId: "m", transferPart: "in" }), tx("Coffee", 26, 8, 2)]);
    expect(screen.getByText("Today · 2 entries")).toBeInTheDocument();
    expect(rows().map((r) => r?.includes("In"))).toEqual([false, false]);
    expect(screen.getAllByText("€2.00")).toHaveLength(2);
  });

  it("four rows at most, all of them counted", () => {
    panel([8, 9, 10, 11, 12].map((hour) => tx(`At ${hour}`, 26, hour, 10)));
    expect(rows()).toHaveLength(4);
    expect(screen.getByText("Today · 5 entries")).toBeInTheDocument();
    expect(screen.getByText("€50.00")).toBeInTheDocument();
  });

  it("no name, or a category since deleted: still says what it is; a goal's part is told", () => {
    panel([tx("a", 26, 10, 5, { description: " " }), tx("b", 26, 9, 6, { description: "", categoryId: "gone" }), tx("Laptop", 26, 8, 900, { fromGoalAmount: 700 })]);
    expect(rows()).toEqual(["🥙ΣουβλάκιαΣουβλάκια€5.00", "•Uncategorised€6.00", "🥙LaptopΣουβλάκια · From a goal€900.00"]);
  });

  it("an empty morning: says so, shows where the writing stopped, and no «0.00»", () => {
    panel([tx("Cinema", 25, 21, 8)]);
    expect(screen.getByText("Nothing written down today")).toBeInTheDocument();
    expect(screen.getByText("Yesterday · Cinema · €8.00")).toBeInTheDocument();
    expect(screen.queryByText("€0.00")).toBeNull();
    expect(links()).toEqual([["All ›", "/transactions"]]);
  });
});

describe("the month in and out", () => {
  const month = (props: Partial<Parameters<typeof MonthInOut>[0]>) => show(<MonthInOut income={0} expenses={0} formatCurrency={money} {...props} />);
  const difference = () => screen.getByText("Difference").nextElementSibling?.textContent;

  it("what is between them, with a sign", () => {
    month({ income: 1850, expenses: 1249.55 });
    expect(difference()).toBe("+€600.45");
  });

  it("more out than in", () => {
    month({ income: 100, expenses: 309.45 });
    expect(difference()).toBe("−€209.45");
  });

  it("what goals paid is not this month's loss", () => {
    // 1,000 − 1,200 + 700.
    month({ income: 1000, expenses: 1200, fromGoals: 700 });
    expect(difference()).toBe("+€500.00");
    expect(screen.getByText("€700.00 paid by goals")).toBeInTheDocument();
  });

  it("nothing either way: no sign and no bar", () => {
    const { container } = month({});
    expect(difference()).toBe("€0.00");
    expect(container.querySelector("[class*=inOutBar]")).toBeNull();
  });

  it.each([
    [40.55, "and €40.55 came in unwritten ›"],
    [-40.55, "and €40.55 not written down ›"],
  ])("what the banks found (%s) is said beside the figure, not put in it", (unlogged, words) => {
    month({ income: 500, expenses: 200, unlogged });
    expect(links()).toEqual([[words, "/accounts"]]);
    expect(difference()).toBe("+€300.00");
  });
});

describe("the position", () => {
  const point = (month: number, over: Partial<NetWorthPoint>) => ({ key: `2026-0${month}`, start: new Date(2026, month - 1, 1), cash: 0, saved: 0, inGoals: 0, inInvestments: 0, owedToMe: 0, owedByMe: 0, net: 0, ...over }) as NetWorthPoint;
  // 13,660 in the banks, 5,610 of it in goals: 8,050 to spend. Owed 500, owing 300: 8,250.
  const now = point(9, { cash: 8050, inGoals: 5860, inInvestments: 2000, saved: 7860, owedToMe: 500, owedByMe: 300, net: 8250 });

  it("the lines come to the headline, and what is left out of it is said apart", () => {
    show(<PositionPanel series={[point(8, { net: 8000.5 }), now]} parts={positionParts(now, 13660, 5610)} formatCurrency={money} locale="en" />);
    const [made, apart] = [...document.querySelectorAll("dl")];
    const rows = lines(made);
    expect(rows).toEqual([
      ["Banks & cash", "€13660.00"],
      ["Of which set aside in goals", "€-5610.00"],
      ["Owed to you", "€500.00"],
      ["You owe", "€-300.00"],
      ["Net position", "€8250.00"],
    ]);
    expect(rows.slice(0, -1).reduce((sum, [, amount]) => sum + figure(amount), 0)).toBe(8250);
    // 5,860 in goals, 5,610 of it in the banks: 250 with someone else.
    expect(lines(apart)).toEqual([
      ["Goal money others keep", "€250.00"],
      ["In investments", "€2000.00"],
    ]);
    expect(screen.getByText(/since the end of/)).toHaveTextContent("▲ €249.50 since the end of August");
  });

  it("before any reading: what the records leave to spend, and every goal beside it", () => {
    const early = point(9, { cash: 900, inGoals: 100, saved: 100, net: 900 });
    show(<PositionPanel series={[early]} parts={positionParts(early, undefined, 0)} formatCurrency={money} locale="en" />);
    const [made, apart] = [...document.querySelectorAll("dl")];
    expect(lines(made)).toEqual([
      ["Available to spend", "€900.00"],
      ["Net position", "€900.00"],
    ]);
    expect(lines(apart)).toEqual([["In goals", "€100.00"]]);
    // One month has nothing to be compared with.
    expect(screen.queryByText(/since the end of/)).toBeNull();
  });

  it("less than last month points down, without a minus", () => {
    show(<PositionPanel series={[point(8, { net: 9000 }), now]} parts={positionParts(now, 13660, 5610)} formatCurrency={money} locale="en" />);
    expect(screen.getByText(/since the end of/)).toHaveTextContent("▼ €750.00 since the end of August");
  });

  it("nothing on record", () => {
    show(<PositionPanel series={[]} parts={undefined} formatCurrency={money} locale="en" />);
    expect(screen.getByText("Nothing on record yet.")).toBeInTheDocument();
  });
});

describe("the tiles", () => {
  it("one a page, its figure and the lines under it", () => {
    show(<TileGrid tiles={[{ to: "/debts", label: "Debts", value: "+€200.00", sub: "in your favour", rows: [{ label: "You owe", value: "€300.00" }, { label: "Owed to you", value: "€500.00" }] }]} />);
    expect(links()).toEqual([["Debts +€200.00 in your favourYou owe€300.00Owed to you€500.00", "/debts"]]);
  });

  it("one still on its way claims nothing, and is a way there all the same", () => {
    show(<TileGrid tiles={[{ to: "/bills", label: "Bills", value: "€0.00", sub: "All clear", rows: [{ label: "Late", value: "€0.00" }], pending: true }]} />);
    expect(links()).toEqual([["Bills", "/bills"]]);
    expect(screen.getByRole("link")).toHaveAttribute("aria-busy", "true");
  });
});

describe("where it went", () => {
  const parts = [
    { label: "Food", amount: 150 },
    { label: "Fuel", amount: 90 },
    { label: "Fun", amount: 30 },
    { label: "Health", amount: 20 },
    { label: "Everything else", amount: 10 },
  ];

  it("the parts come to the total, on the bar as in the list", () => {
    show(<SpendingPanel parts={parts} total={300} formatCurrency={money} />);
    const rows = lines(document.querySelector("dl")!);
    expect(rows.map(([name]) => name)).toEqual(["Food", "Fuel", "Fun", "Health", "Everything else"]);
    expect(rows.reduce((sum, [, amount]) => sum + figure(amount), 0)).toBe(300);
    const widths = [...document.querySelectorAll<HTMLElement>("[class*=spendBar] > span")].map((s) => parseFloat(s.style.width));
    expect(widths.map((w) => Math.round(w * 100) / 100)).toEqual([50, 30, 10, 6.67, 3.33]);
  });

  it("each part a colour of its own, the rest included", () => {
    show(<SpendingPanel parts={parts} total={300} formatCurrency={money} />);
    const colours = [...document.querySelectorAll<HTMLElement>("[class*=spendBar] > span")].map((s) => s.style.background);
    expect(new Set(colours).size).toBe(5);
  });

  it("nothing spent: no panel", () => {
    const { container } = show(<SpendingPanel parts={[]} total={0} formatCurrency={money} />);
    expect(container).toBeEmptyDOMElement();
  });
});

it("a panel has a head only when there is something to put in it", () => {
  show(<Panel title="Today">words</Panel>);
  expect(screen.getByText("Today")).toBeInTheDocument();
  expect(screen.getByText("words")).toBeInTheDocument();
});
