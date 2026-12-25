import { describe, it, expect, vi, beforeAll, beforeEach, afterAll } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18n from "../../i18n";
import MarkPaidModal from "./MarkPaidModal";
import { PeriodPicks } from "./PeriodPicks";
import { payablePeriods } from "./payPeriods";
import { computeBillStatus } from "./billsUtils";
import type { Bill, BillPayment, BillWithStatus } from "../../shared/types/IndexTypes";

// Paying a bill for many periods at once (`[bill:prepay]`, option «Β»): the boxes, the ready lengths, the amount that
// follows them, and what is handed over to be saved.

const wallet = vi.hoisted(() => ({ accounts: [{ id: "alpha", name: "Alpha Bank", kind: "bank", main: true }], holds: 8240, readOn: 24 }));
vi.mock("../transactions/hooks/useTransactions", () => ({ useCategories: () => ({ data: [] }) }));
vi.mock("../accounts/useMoneyAccounts", () => ({
  useAccountList: () => wallet.accounts,
  useMoneyAccounts: () => ({ accounts: wallet.accounts, latest: { checkIn: { at: "2026-12-24T10:00:00.000Z", amounts: { alpha: wallet.holds } }, at: new Date(2026, 11, wallet.readOn) }, transactions: [], checkIns: [], setCheckIns: vi.fn(), readings: [], isLoading: false }),
}));
vi.mock("../../shared/hooks/useCurrencyConverter", () => ({
  useCurrencyConverter: () => ({ format: (n: number) => `€${n.toFixed(2)}`, convert: (n: number) => n, convertToBase: (n: number) => n, baseCurrency: "EUR", displayCurrency: "EUR", symbol: "€" }),
}));

const NOW = new Date(2026, 11, 25, 12);
beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  window.matchMedia = ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false })) as unknown as typeof window.matchMedia;
  await i18n.changeLanguage("en");
});
beforeEach(() => {
  vi.setSystemTime(NOW);
  wallet.holds = 8240;
  wallet.readOn = 24;
});
afterAll(() => vi.useRealTimers());

const RENT = { id: "rent", userId: "u", name: "Rent", amount: 500, categoryId: "c", frequency: "monthly", dueDay: 5, isActive: true, anchorDate: new Date(2026, 0, 1), createdAt: new Date(2026, 0, 1), updatedAt: new Date(2026, 0, 1) } as Bill;
const paid = (periodKey: string) => ({ id: periodKey, userId: "u", billId: "rent", periodKey, amount: 500, paidDate: new Date(2026, 0, 5), createdAt: NOW, transactionId: `t${periodKey}` }) as BillPayment;
const YEAR_2026 = Array.from({ length: 12 }, (_, i) => `2026-${String(i + 1).padStart(2, "0")}`);
const rent = (extra: Partial<Bill> = {}, keys = YEAR_2026) => computeBillStatus({ ...RENT, ...extra }, keys.map(paid), NOW);

const next = () => userEvent.click(screen.getByRole("button", { name: /^Next/ }));
const press = (name: string | RegExp) => userEvent.click(screen.getByRole("button", { name }));
const boxes = () => screen.getByRole("group", { name: /^Which/ });
const lit = () => within(boxes()).queryAllByRole("button", { pressed: true }).map((b) => b.getAttribute("aria-label"));
const amount = () => (screen.getByPlaceholderText("0,00") as HTMLInputElement).value;

/** The form open on the boxes: the one card is chosen by itself, the day is today. */
const open = async (bill: BillWithStatus = rent()) => {
  const onConfirm = vi.fn();
  render(<MarkPaidModal bill={bill} isSaving={false} onClose={() => {}} onConfirm={onConfirm} />);
  await next();
  await next();
  return onConfirm;
};

describe("a year of rent at once", () => {
  it("a day the last reading has counted: the card stays, and it says why", async () => {
    wallet.readOn = 26;
    await open();
    await next();
    await next();
    const check = screen.getByRole("group", { name: "What will happen" });
    expect(check).toHaveTextContent("unchangedThe last balance you entered already includes it");
    expect(check.textContent).not.toContain("→");
  });

  it("one tap on «1 year»: twelve months, €6,000, one payment on the last of them", async () => {
    const onConfirm = await open();
    expect(lit()).toEqual(["Jan 2027"]);
    await press("1 year");
    expect(lit()).toHaveLength(12);
    expect(screen.getByRole("button", { name: "1 year" })).toHaveAttribute("aria-pressed", "true");
    // By hand: 12 × 500 = 6.000.
    expect(screen.getByRole("dialog")).toHaveTextContent("12 months × €500.00 = €6000.00Jan 2027 – Dec 2027");
    await next();
    expect(amount()).toBe("6000");
    expect(screen.getByText(/12 months × €500.00\. If they gave you a discount/)).toBeInTheDocument();
    await next();

    const check = screen.getByRole("group", { name: "What will happen" });
    expect(check).toHaveTextContent("−€6000.00");
    expect(check).toHaveTextContent("One, on 25 Dec 2026");
    // 8.240 − 6.000.
    expect(check).toHaveTextContent("€8240.00 → €2240.00");
    expect(check).toHaveTextContent("Next paymentJanuary 2028");
    expect(screen.getByText("The whole amount counts in the expenses of December, on the day you paid it.")).toBeInTheDocument();
    expect(screen.getByRole("dialog").textContent).not.toMatch(/final bill|clearing/i);

    await press("Mark as paid");
    expect(onConfirm).toHaveBeenCalledTimes(1);
    const [total, , last, part, card, keys] = onConfirm.mock.calls[0];
    expect([total, last, part, card]).toEqual([6000, "2027-12", undefined, "alpha"]);
    expect(keys).toEqual(Array.from({ length: 12 }, (_, i) => `2027-${String(i + 1).padStart(2, "0")}`));
  });

  it("with a discount says how much less, and what a month came to", async () => {
    const onConfirm = await open();
    await press("1 year");
    await next();
    await userEvent.clear(screen.getByPlaceholderText("0,00"));
    await userEvent.type(screen.getByPlaceholderText("0,00"), "5700");
    // 6.000 − 5.700 = 300; 5.700 / 12 = 475.
    expect(screen.getByText("You pay €300.00 less than the €6000.00. It comes to €475.00 a month.")).toBeInTheDocument();
    await next();
    await press("Mark as paid");
    expect(onConfirm.mock.calls[0][0]).toBe(5700);
  });

  it("more than the card holds is stopped at the amount, whatever the months", async () => {
    wallet.holds = 5999;
    const onConfirm = await open();
    await press("1 year");
    await next();
    await next();
    expect(screen.getByPlaceholderText("0,00")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Mark as paid" })).toBeNull();
    expect(onConfirm).not.toHaveBeenCalled();
  });
});

describe("any months, next to each other or not", () => {
  it("a tap adds one and takes it out; the amount starts again from the bill's price", async () => {
    const onConfirm = await open();
    await press("Mar 2027");
    await press("2028");
    await press("Jan 2028");
    // The typed amount belonged to the three before.
    await next();
    expect(amount()).toBe("1500");
    await userEvent.clear(screen.getByPlaceholderText("0,00"));
    await userEvent.type(screen.getByPlaceholderText("0,00"), "1400");
    await press(/Back/);
    // Opens again on the year of the first one chosen.
    expect(lit()).toEqual(["Jan 2027", "Mar 2027"]);
    await press("Mar 2027");
    expect(screen.getByRole("dialog")).toHaveTextContent("2 months × €500.00 = €1000.00Jan 2027, Jan 2028");
    await next();
    expect(amount()).toBe("1000");
    await next();
    // February is the first left unpaid.
    expect(screen.getByRole("group", { name: "What will happen" })).toHaveTextContent("Next paymentFebruary 2027");
    await press("Mark as paid");
    expect(onConfirm.mock.calls[0][5]).toEqual(["2027-01", "2028-01"]);
  });

  it("one month stays an ordinary payment: no list of periods", async () => {
    const onConfirm = await open();
    await next();
    await next();
    await press("Mark as paid");
    expect(onConfirm.mock.calls[0].slice(2)).toEqual(["2027-01", undefined, "alpha", undefined]);
  });

  it("none chosen: said at once, and Next stays there", async () => {
    await open();
    await press("Jan 2027");
    expect(screen.getByText("Choose at least one.")).toBeInTheDocument();
    await next();
    expect(boxes()).toBeInTheDocument();
  });

  it("«All of 2027» takes what is left of it, and gives it back; a paid month cannot be tapped", async () => {
    await open(rent({}, [...YEAR_2026, "2027-05"]));
    await press("All of 2027");
    expect(lit()).toHaveLength(11);
    expect(screen.getByRole("button", { name: "May 2027 done" })).toBeDisabled();
    await press("Take out all of 2027");
    expect(lit()).toEqual([]);
  });

  it("the arrows go from this year's past to four years on, and stop there", async () => {
    await open();
    for (const year of ["2028", "2029", "2030"]) await press(year);
    expect(within(boxes()).getByRole("button", { name: "Dec 2030" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: "2031" })).toBeNull();
  });

  it("this month still owed while later ones are paid: said, not decided", async () => {
    // Due on the 28th: December is not late yet.
    await open(rent({ dueDay: 28 }, YEAR_2026.slice(0, 11)));
    expect(lit()).toEqual(["Dec 2026"]);
    await press("Dec 2026");
    await press("2027");
    await press("Jan 2027");
    expect(screen.getByText(/settles January 2027 early. The current period stays as it is/)).toBeInTheDocument();
    await press("2026");
    await press("Dec 2026");
    expect(screen.queryByText(/The current period stays as it is/)).toBeNull();
  });
});

describe("the other bills", () => {
  it("yearly: years, all on one page", async () => {
    const onConfirm = await open(computeBillStatus({ ...RENT, frequency: "yearly", dueMonth: 2, amount: 180 }, [paid("2026")], NOW));
    expect(screen.getByRole("group", { name: "Which years are you paying?" })).toBeInTheDocument();
    await press("3 years");
    expect(lit()).toEqual(["2027", "2028", "2029"]);
    // 3 × 180 = 540.
    expect(screen.getByRole("dialog")).toHaveTextContent("3 years × €180.00 = €540.00");
    expect(screen.queryByRole("button", { name: /^All of/ })).toBeNull();
    await next();
    await next();
    await press("Mark as paid");
    expect([onConfirm.mock.calls[0][0], onConfirm.mock.calls[0][5]]).toEqual([540, ["2027", "2028", "2029"]]);
  });

  it("every two months: periods, counted as periods", async () => {
    const since = new Date(2026, 10, 1);
    await open(rent({ intervalCount: 2, anchorDate: since, createdAt: since }, ["2026-11"]));
    await press("1 year");
    // Six payments of 500.
    expect(screen.getByRole("dialog")).toHaveTextContent("6 periods × €500.00 = €3000.00");
    expect(lit()[0]).toBe("Jan–Feb 2027");
  });

  it("weekly: a month of weeks at a time", async () => {
    await open(computeBillStatus({ ...RENT, frequency: "weekly", dueDay: 1, amount: 20, createdAt: new Date(2026, 11, 21) }, [paid("2026-W52")], NOW));
    await press("4 weeks");
    // 28 December to 24 January: 4 × 20.
    expect(screen.getByRole("dialog")).toHaveTextContent("4 weeks × €20.00 = €80.0028 Dec 2026 – 24 Jan 2027");
    await press("January 2027");
    expect(lit()).toEqual(["4 Jan", "11 Jan", "18 Jan"]);
  });

  it("in instalments, or from a month pressed on the year grid: one period, no boxes", async () => {
    const bill = rent({}, YEAR_2026);
    const { unmount } = render(<MarkPaidModal bill={bill} isSaving={false} presetPeriodKey="2027-03" onClose={() => {}} onConfirm={() => {}} />);
    await next();
    expect(screen.getByText("Paying for March 2027")).toBeInTheDocument();
    await next();
    expect(amount()).toBe("500");
    unmount();

    render(<MarkPaidModal bill={rent({ frequency: "yearly", dueMonth: 2, installmentCount: 2 }, [])} isSaving={false} onClose={() => {}} onConfirm={() => {}} />);
    await next();
    expect(screen.getByRole("combobox")).toBeInTheDocument();
    await next();
    expect(screen.queryByRole("group", { name: /^Which/ })).toBeNull();
    expect(amount()).toBe("250");
  });

  it("a month of a pause says so: passed over by a ready length, tapped by hand all the same", async () => {
    const bill = rent({ pause: { from: "2027-02", to: "2027-02" } });
    const onChange = vi.fn();
    render(
      <PeriodPicks bill={bill} options={payablePeriods(bill, NOW)} firstKey="2027-01" chosen={[]} onChange={onChange} label="Which months?">
        <span />
      </PeriodPicks>,
    );
    await press("3 months");
    expect(onChange).toHaveBeenLastCalledWith(["2027-01", "2027-03"]);
    await press("Feb 2027 paused");
    expect(onChange).toHaveBeenLastCalledWith(["2027-02"]);
  });
});
