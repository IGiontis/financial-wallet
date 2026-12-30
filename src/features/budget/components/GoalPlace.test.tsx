import { describe, expect, it, vi } from "vitest";
import { render } from "@testing-library/react";
import type { InvestmentGoalWithStats } from "../../../shared/types/IndexTypes";
import { GoalPlace } from "./GoalPlace";

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string, args?: { amount?: string }) => [key, args?.amount].filter(Boolean).join(" ") }) }));

const show = (over: Partial<InvestmentGoalWithStats>) => render(<GoalPlace goal={{ id: "g", isActive: true, targetAmount: 1200, ...over } as InvestmentGoalWithStats} formatCurrency={(n) => `€${n}`} />).container;
const widths = (box: HTMLElement) => {
  const [fill, mark] = box.querySelectorAll<HTMLElement>("[aria-hidden] > span");
  return [fill.style.width, mark.style.left];
};

describe("GoalPlace", () => {
  it("behind: how much, and the mark where it should be", () => {
    const box = show({ place: { should: 600, gap: -120, collected: 480 } });
    expect(box).toHaveTextContent("goals.placeBehind €120goals.placeShould €600");
    expect(widths(box)).toEqual(["40%", "50%"]);
  });

  it("ahead and on track: against this month's end", () => {
    expect(show({ place: { should: 700, gap: 120, collected: 820 } })).toHaveTextContent("goals.placeAhead €120goals.placeMonth €700");
    expect(show({ place: { should: 700, gap: 0, collected: 600 } })).toHaveTextContent("goals.onTrackgoals.placeMonth €700");
  });

  it("level with nothing in it is not started, not on track", () => {
    expect(show({ place: { should: 100, gap: 0, collected: 0 } })).toHaveTextContent("goals.notStartedgoals.placeMonth €100");
  });

  it("nothing for a goal without a place, or paused", () => {
    expect(show({})).toBeEmptyDOMElement();
    expect(show({ isActive: false, place: { should: 600, gap: -120, collected: 480 } })).toBeEmptyDOMElement();
  });
});
