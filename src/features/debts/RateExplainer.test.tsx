import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEventBase from "@testing-library/user-event";
import i18n from "../../i18n";
import { RateHelpButton } from "./RateExplainer";
import { computeDebtStatus } from "./debtsUtils";
import type { Debt } from "../../shared/types/IndexTypes";

// «How it works», beside a floating rate: opened in place, on the reader's own
// loan or on an ordinary mortgage.

const userEvent = userEventBase.setup({ delay: null });
const NOW = new Date(2026, 8, 9);
const euro = (n: number) => `€${n.toFixed(2)}`;
const loan = (over: Partial<Debt> = {}) =>
  computeDebtStatus({ id: "d1", userId: "u", person: "Bank", direction: "owed_by_me", amount: 50000, date: NOW, rateType: "floating", baseRate: 3.1, margin: 0.9, interestRate: 4, termMonths: 120, createdAt: NOW, updatedAt: NOW, ...over } as Debt, [], NOW);

/** The payment of an ordinary loan, by the textbook: P·i / (1 − (1+i)^−n). */
const annuity = (amount: number, yearly: number, months: number) => {
  const i = yearly / 100 / 12;
  return Math.round(((amount * i) / (1 - (1 + i) ** -months)) * 100) / 100;
};

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  await i18n.changeLanguage("en");
});
afterAll(() => {
  vi.useRealTimers();
});

async function open(debt?: ReturnType<typeof loan>) {
  render(<RateHelpButton debt={debt} formatCurrency={euro} locale="en" />);
  await userEvent.click(screen.getByRole("button", { name: "How it works" }));
  return screen.getByRole("region", { name: "How a floating rate works" });
}
/** The two figures of a row of the example: today, and one point up. */
const row = (label: string) => [...screen.getByText(label).parentElement!.children].slice(1).map((c) => c.textContent);

describe("the dot that opens it", () => {
  it("opens in place, no dialog, and closes from itself or from «Got it»", async () => {
    render(<RateHelpButton formatCurrency={euro} locale="en" />);
    const dot = screen.getByRole("button", { name: "How it works" });
    expect(dot).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(dot);
    expect(screen.getByRole("region", { name: "How a floating rate works" })).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Got it" }));
    expect(screen.queryByRole("region")).not.toBeInTheDocument();
    await userEvent.click(dot);
    await userEvent.click(dot);
    expect(screen.queryByRole("region")).not.toBeInTheDocument();
  });
});

describe("with no loan of the reader's", () => {
  it("explains an ordinary mortgage, and says whose figures they are", async () => {
    const panel = await open();
    expect(panel).toHaveTextContent("€100000.00 over 240 payments at 2.3% index + 1.2% margin. Then the index goes up one point.");
    expect(panel).toHaveTextContent("2.3% index+1.2% margin=3.5%");
    expect(panel).toHaveTextContent("240 months, which is 20 years");
    expect(panel).toHaveTextContent("Today, 3.5%");
    expect(panel).toHaveTextContent("At 4.5%");
  });

  it("the payments are the textbook's, and the interest is what they hand over beyond the loan", async () => {
    await open();
    const [now, up] = [annuity(100000, 3.5, 240), annuity(100000, 4.5, 240)];
    expect([now, up]).toEqual([579.96, 632.65]);
    expect(row("Monthly payment")).toEqual([euro(now), euro(up)]);
    const interest = row("Interest to the end").map((s) => Number(s!.slice(1)));
    // To within half a cent on each of the 240 payments.
    expect(Math.abs(interest[0] - (579.96 * 240 - 100000))).toBeLessThanOrEqual(1.2);
    expect(Math.abs(interest[1] - (632.65 * 240 - 100000))).toBeLessThanOrEqual(1.2);
  });

  it("a point moves the payment by nine in a hundred and the end not at all", async () => {
    const panel = await open();
    // 52.69 more on 579.96.
    expect(Math.round((52.69 / 579.96) * 100)).toBe(9);
    expect(panel).toHaveTextContent("here it is 9% more");
    // 240 months on from September 2026, twice.
    expect(row("Finishes")).toEqual(["Sept 2046", "Sept 2046"]);
  });

  it("a fixed loan, which no index moves, gets the ordinary one too", async () => {
    const panel = await open(loan({ rateType: "fixed", baseRate: undefined, margin: undefined, interestRate: 7 }));
    expect(panel).toHaveTextContent("€100000.00 over 240 payments");
    expect(panel).not.toHaveTextContent("Your loan");
  });
});

describe("on the reader's own loan", () => {
  it("every figure is that loan's", async () => {
    const panel = await open(loan());
    expect(panel).toHaveTextContent("Your loan, and what one point on the index would do to it.");
    expect(panel).not.toHaveTextContent("€100000.00");
    expect(panel).toHaveTextContent("3.1% index+0.9% margin=4%");
    const help = within(panel);
    expect(help.getByText(/the capital\. €50000\.00/)).toBeInTheDocument();
    expect(row("Monthly payment")).toEqual([euro(annuity(50000, 4, 120)), euro(annuity(50000, 5, 120))]);
    expect(row("Finishes")).toEqual(["Sept 2036", "Sept 2036"]);
  });

  it.each([
    [18, "repaid in. 18 months, which is 1 year and 6 months."],
    [13, "repaid in. 13 months, which is 1 year and 1 month."],
    [24, "repaid in. 24 months, which is 2 years."],
    [5, "repaid in: 5 months."],
  ])("a term of %i months is said as it is", async (termMonths, words) => {
    expect(await open(loan({ termMonths }))).toHaveTextContent(words);
  });

  it("the term is the whole loan's, not what is left of it", async () => {
    // 24 months, begun a year ago.
    const { date } = loan({});
    const begun = new Date(date);
    begun.setFullYear(begun.getFullYear() - 1);
    expect(await open(loan({ termMonths: 24, date: begun }))).toHaveTextContent("24 months, which is 2 years.");
  });
});
