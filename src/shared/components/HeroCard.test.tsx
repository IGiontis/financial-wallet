import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { HeroCard, HeroLines, HeroNote } from "./HeroCard";
import { hero, heroBar, heroFigure } from "../../test/heroCard";

describe("the big card", () => {
  it("its label, its figure, and nothing that was not given", () => {
    render(<HeroCard label="Available" value="€600.60" />);
    expect(hero()).toHaveTextContent(/^Available€600\.60$/);
    expect(heroFigure()).toBe("€600.60");
    expect(heroBar()).toBeUndefined();
  });

  it("the bar with a word at each end, never past either end", () => {
    const { rerender } = render(<HeroCard label="Put in" value="€50.00" percent={62.5} start="in 2 goals" end="€30.00 left" />);
    expect(heroBar()).toBe(62.5);
    expect(hero()).toHaveTextContent(/in 2 goals€30\.00 left$/);
    rerender(<HeroCard label="Put in" value="€50.00" percent={140} />);
    expect(heroBar()).toBe(100);
    rerender(<HeroCard label="Put in" value="−€50.00" percent={-12} />);
    expect(heroBar()).toBe(0);
  });

  it("what the figure is made of: what is taken off carries its minus", () => {
    render(
      <HeroCard label="Available" value="€600.60" action={<a href="/accounts">Add banks</a>}>
        <HeroLines label="Where it is" rows={[{ key: "b", label: "Banks", value: "€1050.60" }, { key: "g", label: "In goals", value: "€450.00", less: true }]} />
        <HeroNote>As read on Wed 30 Dec</HeroNote>
      </HeroCard>,
    );
    expect(screen.getAllByRole("term").map((term) => [term.textContent, term.nextElementSibling?.textContent])).toEqual([
      ["Banks", "€1050.60"],
      ["In goals", "−€450.00"],
    ]);
    expect(screen.getByRole("link", { name: "Add banks" })).toBeInTheDocument();
    expect(screen.getByText("As read on Wed 30 Dec")).toBeInTheDocument();
  });
});
