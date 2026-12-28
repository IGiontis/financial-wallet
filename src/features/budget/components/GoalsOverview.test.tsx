import { describe, it, expect, beforeAll } from "vitest";
import { render, screen, within } from "@testing-library/react";
import i18n from "../../../i18n";
import type { InvestmentGoalWithStats } from "../../../shared/types/IndexTypes";
import type { MonthMoves } from "./goalOverview";
import { GoalsOverview, type OverviewTile } from "./GoalsOverview";
import { FiTarget, FiTrendingUp } from "react-icons/fi";
import { tileOf, tileTone } from "../../../test/moneyTile";

// The three blocks as they are read: the boxes, the goals nearest their figure, the year's moves.

const money = (n: number) => `€${n.toFixed(2).replace(/\B(?=(\d{3})+\.)/g, ",")}`;
const goal = (id: string, name: string, icon?: string) => ({ id, name, icon }) as InvestmentGoalWithStats;
/** November 2025 to October 2026, empty but for the months given. */
const year = (moves: Record<number, [deposits: number, withdrawals: number]>): MonthMoves[] =>
  Array.from({ length: 12 }, (_, i) => ({ start: new Date(2025, 10 + i, 1), deposits: moves[i]?.[0] ?? 0, withdrawals: moves[i]?.[1] ?? 0 }));
const TILES: OverviewTile[] = [
  { label: "Saved", value: "€1,200.00", sub: "in 2 goals", tone: "income", icon: FiTrendingUp },
  { label: "Still to go", value: "€800.00", icon: FiTarget },
];

const renderOverview = (props: Partial<Parameters<typeof GoalsOverview>[0]> = {}) =>
  render(<GoalsOverview loading={false} tiles={TILES} nearTitle="Nearly there" nearEmpty="No goal is running." near={[]} moves={year({})} chartTone="goal" formatCurrency={money} {...props} />);
const chart = () => screen.getByRole("group", { name: "Over time" });
const month = (name: string) => within(chart()).getByText(name).parentElement!;

beforeAll(async () => {
  window.matchMedia ??= ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false })) as unknown as typeof window.matchMedia;
  await i18n.changeLanguage("en");
});

describe("the year's moves", () => {
  // In: 1,150.25 + 300 + 49.75 = 1,500. Out: 50 + 20.50 = 70.50.
  const moves = year({ 2: [1150.25, 0], 5: [300, 50], 11: [49.75, 20.5] });

  it("adds up to the twelve months, in and out apart", () => {
    renderOverview({ moves });
    expect(screen.getByText("12 months: €1,500.00 in · €70.50 out")).toBeInTheDocument();
  });

  it("writes whole euros under the bars and keeps the cents, and what came out, for the pointer", () => {
    renderOverview({ moves });
    expect(month("Jan")).toHaveTextContent("Jan€1,150");
    expect(month("Jan")).toHaveAttribute("title", "+€1,150.25");
    expect(month("Apr")).toHaveTextContent("Apr€300");
    expect(month("Apr")).toHaveAttribute("title", "+€300.00 · −€50.00");
    expect(month("Oct")).toHaveTextContent("Oct€50");
    expect(month("Nov")).toHaveTextContent("Nov—");
  });

  it("draws the months in order, each as long as its share of the highest, which alone stands out", () => {
    renderOverview({ moves });
    const bars = [...chart().children] as HTMLElement[];
    expect(bars.map((b) => b.firstElementChild?.textContent)).toEqual(["Nov", "Dec", "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct"]);
    expect(month("Jan").style.getPropertyValue("--fill")).toBe("100%");
    // 300 / 1,150.25 = 26.08…%
    expect(parseFloat(month("Apr").style.getPropertyValue("--fill"))).toBeCloseTo(26.08, 1);
    expect(bars.filter((b) => /marked/.test(b.className))).toEqual([month("Jan")]);
  });

  it("a year of nothing says so, with no chart and no «0.00 in»", () => {
    renderOverview();
    expect(screen.getByText("No moves in the last 12 months.")).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "Over time" })).toBeNull();
    expect(screen.queryByText(/12 months:/)).toBeNull();
  });

  it("a year when money only came out is not empty", () => {
    renderOverview({ moves: year({ 3: [0, 80] }) });
    expect(screen.getByText("12 months: €0.00 in · €80.00 out")).toBeInTheDocument();
  });
});

describe("the goals nearest their figure", () => {
  it("each with its share and both sums; 99.6% is not there yet", () => {
    renderOverview({
      near: [
        { goal: goal("a", "Trip", "✈️"), saved: 498, target: 500, pct: 99.6 },
        { goal: goal("b", "Laptop"), saved: 300, target: 1200, pct: 25 },
      ],
    });
    const [trip, laptop] = within(screen.getByRole("heading", { name: "Nearly there" }).parentElement!).getAllByRole("listitem");
    expect(trip).toHaveTextContent("✈️ Trip99%€498.00 / €500.00");
    expect(within(trip).getByRole("progressbar", { name: "Trip" })).toHaveAttribute("aria-valuenow", "99");
    // No icon of its own: the target.
    expect(laptop).toHaveTextContent("🎯 Laptop25%€300.00 / €1,200.00");
    expect(screen.queryByText("No goal is running.")).toBeNull();
  });

  it("none: the screen's own words", () => {
    renderOverview();
    expect(screen.getByText("No goal is running.")).toBeInTheDocument();
    expect(screen.queryByRole("progressbar")).toBeNull();
  });
});

describe("the boxes", () => {
  it("each figure under its name, with its line where there is one", () => {
    renderOverview({ footer: <p>Paused goals are left out.</p> });
    expect(tileOf("Saved")).toHaveTextContent(/^Saved €1,200\.00 in 2 goals$/);
    expect(tileOf("Still to go")).toHaveTextContent(/^Still to go €800\.00$/);
    expect([tileTone("Saved"), tileTone("Still to go")]).toEqual(["income", undefined]);
    expect(screen.getByText("Paused goals are left out.")).toBeInTheDocument();
  });

  it("while loading: no figure, no empty state, nothing that is not known yet", () => {
    const { container } = renderOverview({ loading: true, footer: <p>Paused goals are left out.</p> });
    expect(container.querySelector("[aria-busy=true]")).not.toBeNull();
    expect(container).not.toHaveTextContent(/€|Saved|No goal|No moves|Paused/);
  });
});

describe("the big card", () => {
  it("stands before the boxes, and its place is kept while loading", () => {
    const { container, unmount } = renderOverview({ hero: <p>Put in so far</p> });
    expect(screen.getByText("Put in so far").compareDocumentPosition(tileOf("Saved")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    unmount();
    const waiting = renderOverview({ hero: <p>Put in so far</p>, loading: true });
    expect(waiting.container).not.toHaveTextContent("Put in so far");
    // As many boxes waiting as will come.
    expect(waiting.container.querySelectorAll("[class*=_tiles_] > *")).toHaveLength(TILES.length);
    expect(container).toBeEmptyDOMElement();
  });
});
