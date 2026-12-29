import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { FiTarget } from "react-icons/fi";
import { MemoryRouter } from "react-router-dom";
import { MoneyTile, MoneyTileRows, MoneyTiles, MoneyTilesSkeleton } from "./MoneyTile";
import { toneOfNet } from "../utils/tone";

// The one tile every page's figures sit in.

const tile = () => document.querySelector("[class*=_tile_]") as HTMLElement;

describe("a tile's colour is what its figure means", () => {
  it.each([
    ["income", /_income_/],
    ["expense", /_expense_/],
  ] as const)("%s wears its wash", (tone, look) => {
    render(<MoneyTile label="In" value="€10.00" tone={tone} />);
    expect(tile().className).toMatch(look);
  });

  it("a figure with no side stays white, and a state colours the figure alone", () => {
    render(<MoneyTile label="Late" value="2" ink="var(--expense-text)" />);
    expect(tile().className).not.toMatch(/_income_|_expense_/);
    expect(screen.getByText("2").style.color).toBe("var(--expense-text)");
  });

  it("a net takes its side to the cent", () => {
    expect([0.01, -0.01, 0, 0.004, -0.004, 1200].map(toneOfNet)).toEqual(["income", "expense", undefined, undefined, undefined, "income"]);
  });
});

describe("a tile that opens", () => {
  it("is a button that says its label and figure apart, with a «›»", async () => {
    const open = vi.fn();
    render(<MoneyTile label="January" value="€581.01" sub="3 bills" onOpen={open} />);
    await userEvent.click(screen.getByRole("button", { name: "January €581.01 3 bills" }));
    expect(open).toHaveBeenCalledOnce();
    expect(tile().querySelectorAll("svg")).toHaveLength(1);
  });

  it("or a link to its page", () => {
    render(<MemoryRouter><MoneyTile label="Goals" value="62%" to="/goals" icon={FiTarget} /></MemoryRouter>);
    expect(screen.getByRole("link", { name: "Goals 62%" })).toHaveAttribute("href", "/goals");
  });

  it("one that opens nothing is neither, and shows no «›»", () => {
    render(<MoneyTile label="Usual month" value="€623.21" />);
    expect(screen.queryByRole("button")).toBeNull();
    expect(tile().querySelector("svg")).toBeNull();
  });

  it("with an eye in its corner, the eye is the button and the icon gives it its place", () => {
    render(<MoneyTile label="In" value="€10.00" icon={FiTarget} corner={<button type="button">See</button>} />);
    expect(screen.getAllByRole("button")).toHaveLength(1);
    expect(tile().querySelector("[class*=_icon_]")).toBeNull();
  });
});

describe("while it loads", () => {
  it("claims no figure, no line and no colour", () => {
    render(<MoneyTile label="Went out" value="€0.00" sub="All clear" tone="expense" pending><MoneyTileRows rows={[{ label: "Late", value: "€0.00" }]} /></MoneyTile>);
    // A skeleton's bars hold an invisible character.
    expect(tile().textContent!.replace(/\u200c/g, "").trim()).toBe("Went out");
    expect(tile()).toHaveAttribute("aria-busy", "true");
    expect(tile().className).not.toMatch(/_expense_/);
  });

  it("the row keeps a place for each tile, under its own name", () => {
    render(<MoneyTilesSkeleton tiles={[{ label: "In" }, { label: "Out" }, { label: "Left" }]} />);
    expect([...document.querySelectorAll("[class*=_tile_][aria-busy]")].map((el) => el.textContent!.replace(/\u200c/g, "").trim())).toEqual(["In", "Out", "Left"]);
  });

  it("holds the lines the tile will have", () => {
    const count = () => document.querySelectorAll(".react-loading-skeleton").length;
    const { rerender } = render(<MoneyTile pending label="In" bars={{ sub: false }} />);
    const figure = count();
    rerender(<MoneyTile pending label="In" />);
    expect(count()).toBe(figure + 1);
    rerender(<MoneyTile pending label="In" bars={{ sub: false, rows: 2 }} />);
    expect(count()).toBeGreaterThan(figure + 1);
  });
});

it("a row says how many go in a line on a wide screen", () => {
  render(<MoneyTiles across={3}><MoneyTile label="A" value="1" /></MoneyTiles>);
  expect(tile().parentElement!.className).toMatch(/_across3_/);
});
