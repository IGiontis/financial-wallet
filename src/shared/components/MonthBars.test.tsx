import { beforeAll, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18n from "../../i18n";
import { MonthBars, MonthBarsSkeleton, type MonthBar } from "./MonthBars";

// A run of months as bars: each length is its share of the longest, and the skeleton stands on the same months.

const fmt = (n: number) => `€${n}`;
const bar = (m: number, total: number, paid?: number): MonthBar => ({ start: new Date(2027, m, 1), total, paid, title: `M${m + 1}` });
const YEAR = [bar(0, 200), bar(1, 50, 25), bar(2, 0)];
const show = (props: Partial<Parameters<typeof MonthBars>[0]> = {}) =>
  render(<MonthBars months={YEAR} formatCurrency={fmt} locale="en" label="Year" highTone="expense" lowTone="income" {...props} />);
const items = (box: Element) => [...box.querySelectorAll<HTMLElement>("[class*=_item_]")];
const names = (box: Element) => items(box).map((item) => item.querySelector("[class*=_month_]")!.textContent);

beforeAll(async () => {
  window.matchMedia ??= ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false })) as unknown as typeof window.matchMedia;
  await i18n.changeLanguage("en");
});

describe("the bars", () => {
  it("each as long as its share of the highest, a dash where nothing lands", () => {
    show();
    const bars = items(screen.getByRole("group", { name: "Year" }));
    expect(bars.map((b) => b.style.getPropertyValue("--fill"))).toEqual(["100%", "25%", "0%"]);
    expect(bars.map((b) => b.style.getPropertyValue("--paid"))).toEqual(["0%", "50%", "0%"]);
    expect(bars[2]).toHaveTextContent("—");
  });

  it("a press opens that month", async () => {
    const onOpen = vi.fn();
    show({ onOpen });
    await userEvent.click(screen.getByTitle("M2"));
    expect(onOpen).toHaveBeenCalledWith(1);
  });

  it("says what the stripes are only when a month has some", () => {
    show({ paidLegend: "Paid" });
    expect(screen.getByText("Paid")).toBeInTheDocument();
    show({ months: [bar(0, 10)], paidLegend: "Settled" });
    expect(screen.queryByText("Settled")).toBeNull();
  });
});

it("while the figures come: the same months, and no figure", () => {
  const real = show({ months: Array.from({ length: 12 }, (_, i) => bar(10 + i, 10)) });
  const waiting = render(<MonthBarsSkeleton first={new Date(2027, 10, 1)} />);
  expect(names(waiting.container)).toEqual(names(real.container));
  expect(waiting.container).not.toHaveTextContent(/€|—/);
});
