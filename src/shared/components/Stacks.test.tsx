import { beforeEach, describe, expect, it } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Stacks, type StackHead } from "./Stacks";

type Group = StackHead & { rows: string[] };
const groups: Group[] = [
  { id: "overdue", label: "Overdue", urgent: true, rows: ["Tyres"] },
  { id: "2027-03", label: "March", year: 2027, rows: ["Rome", "Insurance"] },
  { id: "2027-06", label: "June", year: 2027, rows: ["Holidays"] },
  { id: "2028-10", label: "October", year: 2028, rows: ["Kitchen"] },
  { id: "none", label: "No deadline", rows: ["Rainy day"] },
];
const draw = (key = "k") =>
  render(
    <Stacks groups={groups} storageKey={key} count={(g) => g.rows.length} totals={(g) => `${g.rows.length} left`} yearTotals={(months) => `${months.length} months`} yearAs="h3">
      {(g) => g.rows.map((row) => <p key={row}>{row}</p>)}
    </Stacks>,
  );

beforeEach(() => localStorage.clear());

describe("rows in stacks", () => {
  it("each year heads its own months only", () => {
    draw();
    expect(screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual(["20272 months", "20281 months"]);
    const year = screen.getByRole("region", { name: "2027" });
    expect(within(year).getAllByRole("button").map((b) => b.textContent)).toEqual(["March22 left", "June11 left"]);
    expect(within(screen.getByRole("region", { name: "2028" })).getByText("Kitchen")).toBeInTheDocument();
    for (const outside of ["Tyres", "Rainy day"]) expect(screen.getByText(outside).closest("[aria-label]")).toBeNull();
  });

  it("a stack shut stays shut the next time, and only that one", async () => {
    const { unmount } = draw();
    await userEvent.click(screen.getByRole("button", { name: /^March/ }));
    expect(screen.queryByText("Rome")).toBeNull();
    unmount();

    draw();
    expect(screen.getByRole("button", { name: /^March/ })).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("Rome")).toBeNull();
    expect(screen.getByText("Holidays")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /^March/ }));
    expect(screen.getByText("Rome")).toBeInTheDocument();
  });

  it("another list keeps its own", async () => {
    const { unmount } = draw("one");
    await userEvent.click(screen.getByRole("button", { name: /^March/ }));
    unmount();
    draw("two");
    expect(screen.getByText("Rome")).toBeInTheDocument();
  });
});
