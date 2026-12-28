import { describe, it, expect, beforeAll } from "vitest";
import { render, screen, within } from "@testing-library/react";
import i18n from "../../../i18n";
import type { PaydayOutlook } from "../overviewTabs";
import { PaydayAnswer, PaydayCard } from "./PaydayCard";
import { hero } from "../../../test/heroCard";

// The verdict, the figure and what it is made of. Every sum on the card is added up again here from what is printed.

const NOW = new Date(2026, 8, 26, 12); // Saturday 26 September
const money = (n: number) => `€${n.toFixed(2)}`;

// 1,000 + 200 − 300 − 150 − 50 = 700 left; five days to the 1st, 140 a day.
const MAKES_IT: PaydayOutlook = {
  date: new Date(2026, 9, 1),
  known: true,
  days: 5,
  start: 1000,
  incoming: 200,
  bills: 300,
  commitments: 150,
  lines: 50,
  left: 700,
  lowest: 550,
  perDay: 140,
  path: [],
};
// 100 + 20 − 300 − 45.50 = −225.50.
const SHORT: PaydayOutlook = { ...MAKES_IT, start: 100, incoming: 20, bills: 300, commitments: 45.5, lines: 0, left: -225.5, lowest: -225.5, perDay: 0, breaksOn: new Date(2026, 8, 28), breaksAt: "Rent" };

const renderAnswer = (outlook: PaydayOutlook) => render(<PaydayAnswer outlook={outlook} now={NOW} formatCurrency={money} locale="en" />);
/** Every amount printed in an element, in order. */
const amounts = (el: HTMLElement) => [...(el.textContent ?? "").matchAll(/€(-?[\d.]+\d)/g)].map((m) => Number(m[1]));
const bar = () => [...document.querySelectorAll<HTMLElement>("[class*=heroBar] > span")].map((s) => parseFloat(s.style.width));

beforeAll(async () => {
  await i18n.changeLanguage("en");
});

describe("making it", () => {
  it("says so, with what is left on the evening before the pay", () => {
    renderAnswer(MAKES_IT);
    expect(screen.getByText("You make it to payday")).toBeInTheDocument();
    expect(screen.getByText("€700.00")).toBeInTheDocument();
    expect(screen.getByText("left on Wed 30 Sep, before pay on Thu 1 Oct")).toBeInTheDocument();
  });

  it("the parts under the bar come back to the money there was", () => {
    renderAnswer(MAKES_IT);
    expect(screen.getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "Bills €300.00",
      "Goals & instalments €150.00",
      "Your own €50.00",
      "Coming in €200.00",
      "Left €700.00 · ≈€140.00/day",
    ]);
    const [bills, commitments, lines, incoming, left] = amounts(screen.getByRole("list"));
    expect(bills + commitments + lines + left - incoming).toBe(1000);
  });

  it("the bar is filled exactly: each part its share of the 1,200", () => {
    renderAnswer(MAKES_IT);
    // 300, 150, 50 and 700 of 1,200.
    expect(bar()).toEqual([25, 12.5, expect.closeTo(4.1667, 3), expect.closeTo(58.3333, 3)]);
    expect(bar().reduce((sum, w) => sum + w, 0)).toBeCloseTo(100, 6);
  });

  it("names only what there is", () => {
    renderAnswer({ ...MAKES_IT, incoming: 0, commitments: 0, lines: 0, left: 700 });
    expect(screen.getAllByRole("listitem").map((li) => li.textContent)).toEqual(["Bills €300.00", "Left €700.00 · ≈€140.00/day"]);
  });

  it("down to the last cent is still making it", () => {
    renderAnswer({ ...MAKES_IT, start: 300, incoming: 0, bills: 300, commitments: 0, lines: 0, left: 0, lowest: 0, perDay: 0 });
    expect(screen.getByText("You make it to payday")).toBeInTheDocument();
    expect(bar()).toEqual([100, 0]);
  });

  it("with no pay planned, the month's end is the day", () => {
    renderAnswer({ ...MAKES_IT, known: false, date: new Date(2026, 8, 30) });
    expect(screen.getByText("You make it to the end of the month")).toBeInTheDocument();
    expect(screen.getByText("left on Wed 30 Sep, the month’s last day")).toBeInTheDocument();
  });

  it("pay due today, or late, has no evening before it", () => {
    renderAnswer({ ...MAKES_IT, date: new Date(2026, 8, 26) });
    expect(screen.getByText("left today, before the pay comes in")).toBeInTheDocument();
  });
});

describe("not making it", () => {
  it("a receipt that ends on the figure above it", () => {
    renderAnswer(SHORT);
    expect(screen.getByText("You don't make it to payday")).toBeInTheDocument();
    expect(screen.getByText("on Wed 30 Sep, before pay on Thu 1 Oct")).toBeInTheDocument();
    const rows = screen.getAllByRole("term").map((dt) => [dt.textContent, dt.nextElementSibling?.textContent]);
    expect(rows).toEqual([
      ["You have now", "€100.00"],
      ["+Coming in", "€20.00"],
      ["−Bills", "€300.00"],
      ["−Instalments & goals", "€45.50"],
      ["=Left", "€-225.50"],
    ]);
    const total = rows.slice(0, -1).reduce((sum, [what, amount]) => sum + (what?.startsWith("−") ? -1 : 1) * Number(amount?.slice(1)), 0);
    expect(total).toBe(-225.5);
    expect(screen.getAllByText("€-225.50")).toHaveLength(2);
  });

  it("the day it runs out, and what did it when one thing did", () => {
    renderAnswer(SHORT);
    expect(screen.getByText("Below zero from Mon 28 Sep, because of “Rent”.")).toBeInTheDocument();
    expect(bar()).toEqual([]);
  });

  it("a slow drain has a day and no name", () => {
    renderAnswer({ ...SHORT, breaksAt: undefined });
    expect(screen.getByText("Below zero from Mon 28 Sep.")).toBeInTheDocument();
  });

  it("under on the way is not making it, though the last evening is above zero", () => {
    renderAnswer({ ...MAKES_IT, lowest: -10, breaksOn: new Date(2026, 8, 27) });
    expect(screen.getByText("You don't make it to payday")).toBeInTheDocument();
    expect(screen.getByText("left on Wed 30 Sep, before pay on Thu 1 Oct")).toBeInTheDocument();
  });

  it("nothing at all is still a line, so the receipt starts somewhere", () => {
    renderAnswer({ ...SHORT, start: 0 });
    expect(screen.getAllByRole("term")[0]).toHaveTextContent("You have now");
  });

  it("with no pay planned", () => {
    renderAnswer({ ...SHORT, known: false, date: new Date(2026, 8, 30) });
    expect(screen.getByText("You don't make it to the end of the month")).toBeInTheDocument();
    expect(screen.getByText("on Wed 30 Sep, the month’s last day")).toBeInTheDocument();
  });
});

it("day by day: the lowest day is marked, never the pay itself", () => {
  const day = (d: number, balance: number, pay?: boolean) => ({ date: new Date(2026, 8, d), balance, ...(pay ? { pay } : {}) });
  renderAnswer({ ...MAKES_IT, path: [day(26, 1000), day(27, 550), day(28, 700), day(29, 100, true)] });
  expect(screen.getByRole("figure", { name: "Your money until payday. Lowest: €550.00 on Sun 27 Sep." })).toHaveTextContent("payday");
});

describe("the card around it", () => {
  const renderCard = (props: Partial<Parameters<typeof PaydayCard>[0]> = {}) =>
    render(<PaydayCard label="Your money" figure={1000} origin="From your banks" footer={<a href="/planner">Planner</a>} outlook={MAKES_IT} now={NOW} formatCurrency={money} locale="en" {...props} />);

  it("the money there is, where it comes from, and the answer", () => {
    renderCard();
    expect(screen.getByText("Your money")).toBeInTheDocument();
    expect(screen.getByText("€1000.00")).toBeInTheDocument();
    expect(screen.getByText("From your banks")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Planner" })).toBeInTheDocument();
  });

  it.each([false, true])("while loading (two cards: %s): no figure and no verdict", (split) => {
    const { container } = renderCard({ isLoading: true, split });
    expect(container).not.toHaveTextContent(/€|You make it|From your banks/);
    expect(container).toHaveTextContent("Your money");
  });

  it("in two cards: the money in one, the answer in the other", () => {
    const { container } = renderCard({ split: true });
    const own = hero();
    const answer = container.querySelector<HTMLElement>(".card")!;
    expect(own).toHaveTextContent("Your money€1000.00From your banks");
    expect(own).not.toHaveTextContent("You make it");
    expect(within(answer).getByText("You make it to payday")).toBeInTheDocument();
    expect(within(answer).getByRole("link", { name: "Planner" })).toBeInTheDocument();
  });

  it("a figure of one's own takes the printed one's place", () => {
    renderCard({ figureSlot: <input aria-label="What if I had" /> });
    expect(screen.getByLabelText("What if I had")).toBeInTheDocument();
    expect(screen.queryByText("€1000.00")).toBeNull();
  });
});
