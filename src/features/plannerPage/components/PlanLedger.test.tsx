import { beforeAll, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEventBase from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import i18n from "../../../i18n";
import { PlanLedger, type LedgerItem } from "./PlanLedger";

// «Your numbers»: in, out and what is left, added up from the rows under them.

const userEvent = userEventBase.setup({ delay: null });
const euro = (n: number) => `€${n.toFixed(2)}`;
const item = (id: string, label: string, total: number, over: Partial<LedgerItem> = {}): LedgerItem => ({ id, label, total, enabled: true, canToggle: true, ...over });

const IN = [item("sal", "Salary", 4350), item("rent-in", "Rent I collect", 1200.1)];
const OUT = [item("power", "Power", -195.05, { group: "Bills" }), item("food", "Food", -900, { group: "Mine" }), item("net", "Internet", -90.25, { group: "Bills" })];

beforeAll(async () => {
  await i18n.changeLanguage("en");
});

function open(inItems = IN, outItems = OUT, over: Partial<Parameters<typeof PlanLedger>[0]> = {}) {
  const said = { onToggle: vi.fn(), onAddIn: vi.fn(), onAddOut: vi.fn() };
  render(
    <MemoryRouter>
      <PlanLedger inItems={inItems} outItems={outItems} months={3} monthsLabel="3" formatCurrency={euro} {...said} {...over} />
    </MemoryRouter>,
  );
  return said;
}
const figures = () => ["In", "Out", "Left"].map((label) => screen.getByText(label, { selector: "span" }).nextElementSibling!.textContent);
const toOut = () => userEvent.click(screen.getByRole("button", { name: /^Out · / }));
const row = (name: string) => screen.getByText(name).closest<HTMLElement>("[class*=_scaleRow_]")!;

describe("a group in parts", () => {
  const goal = (id: string, total: number, part: string) => item(id, id, total, { group: "Goals", part });
  const parts = () => [...document.querySelectorAll("[class*=_scalePart_]")].map((p) => p.textContent);

  it("names each part with its own sum, and they add up to the group's", async () => {
    open(IN, [...OUT, goal("Trip", -100.1, "2027"), goal("Ski", -50, "2027"), goal("Car", -200.2, "2028")]);
    await toOut();
    expect(parts()).toEqual(["2027−€150.10", "2028−€200.20"]);
    expect(screen.getByRole("region", { name: "Goals" }).querySelector("[class*=_scaleHeading_]")).toHaveTextContent("Goals−€350.30");
    expect(within(screen.getByRole("region", { name: "Goals" })).getAllByRole("switch")).toHaveLength(3);
  });

  it("names none when there is only one", async () => {
    open(IN, [goal("Trip", -100, "2027"), goal("Ski", -50, "2027")]);
    await toOut();
    expect(parts()).toEqual([]);
    expect(screen.getAllByRole("switch")).toHaveLength(2);
  });
});

describe("the three figures", () => {
  it("are the rows' own sums, whichever side is shown", async () => {
    open();
    // 4.350 + 1.200,10 = 5.550,10; 195,05 + 900 + 90,25 = 1.185,30.
    const expected = ["+€5550.10", "−€1185.30", "+€4364.80"];
    expect(figures()).toEqual(expected);
    expect(Math.round((5550.1 - 1185.3) * 100) / 100).toBe(4364.8);
    expect(screen.getByText("over the 3 months you are looking at")).toBeInTheDocument();
    await toOut();
    expect(figures()).toEqual(expected);
  });

  it("more out than in is a minus", () => {
    open([item("tips", "Tips", 100)], [item("food", "Food", -100.01)]);
    expect(figures()).toEqual(["+€100.00", "−€100.01", "−€0.01"]);
  });

  it("nothing in the plan yet: zeros with no sign, and an invitation on the way out", async () => {
    open([], [], { inFooter: <p>no incomes yet</p> });
    expect(figures()).toEqual(["€0.00", "€0.00", "€0.00"]);
    expect(screen.getByText("no incomes yet")).toBeInTheDocument();
    await toOut();
    expect(screen.getByText("Nothing yet. Add a monthly cost below.")).toBeInTheDocument();
    expect(screen.queryByText("no incomes yet")).not.toBeInTheDocument();
  });
});

describe("one side at a time", () => {
  it("starts on what comes in; the other is a tap away, each with how many it holds", async () => {
    open();
    expect(screen.getByRole("button", { name: "In · 2" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("Salary")).toBeInTheDocument();
    expect(screen.queryByText("Power")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Out · 3" }));
    expect(screen.getByText("Power")).toBeInTheDocument();
    expect(screen.queryByText("Salary")).not.toBeInTheDocument();
  });

  it("groups what goes out, each group's rows together under its own total", async () => {
    open();
    await toOut();
    const bills = screen.getByRole("region", { name: "Bills" });
    expect(bills).toHaveTextContent("−€285.30"); // 195,05 + 90,25
    expect(within(bills).getByText("Power")).toBeInTheDocument();
    expect(within(bills).getByText("Internet")).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Mine" })).toHaveTextContent("Mine−€900.00");
  });

  it("the add under each side is that side's", async () => {
    const { onAddIn, onAddOut } = open();
    await userEvent.click(screen.getByRole("button", { name: "Add extra pay on a date" }));
    expect([onAddIn.mock.calls.length, onAddOut.mock.calls.length]).toEqual([1, 0]);
    await toOut();
    await userEvent.click(screen.getByRole("button", { name: "Add a cost" }));
    expect([onAddIn.mock.calls.length, onAddOut.mock.calls.length]).toEqual([1, 1]);
  });
});

describe("a row", () => {
  it("opens on a tap and does not switch; the eye switches and does not open", async () => {
    const onOpen = vi.fn();
    const { onToggle } = open([item("sal", "Salary", 4350, { onOpen, openLabel: "Salary: details" })]);
    await userEvent.click(screen.getByRole("button", { name: "Salary: details" }));
    expect(onOpen).toHaveBeenCalledTimes(1);
    expect(onToggle).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("switch", { name: "Salary: take it out of the plan" }));
    expect(onToggle).toHaveBeenCalledExactlyOnceWith("sal");
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it("taken out: says so instead of a figure, adds nothing, and its eye puts it back", () => {
    open([IN[0], item("rent-in", "Rent I collect", 0, { enabled: false })]);
    expect(row("Rent I collect")).toHaveTextContent(/^Rent I collectoff$/);
    expect(screen.getByRole("switch", { name: "Rent I collect: put it in the plan" })).toHaveAttribute("aria-checked", "false");
    expect(figures()[0]).toBe("+€4350.00");
  });

  it("outside the months shown: its amount and why, with no eye to press", () => {
    open([item("bonus", "Bonus", 0, { canToggle: false, aside: { amount: "€700.00", tag: "not in range", hint: "Widen the horizon." } })]);
    expect(row("Bonus")).toHaveTextContent(/^Bonusnot in range€700\.00$/);
    expect(screen.getByText("not in range")).toHaveAttribute("title", "Widen the horizon.");
    expect(within(row("Bonus")).queryByRole("switch")).not.toBeInTheDocument();
    expect(figures()[0]).toBe("€0.00");
  });

  it("changed on a page of its own is a link there", () => {
    open([item("lent", "Nikos", 50, { link: { to: "/debts", label: "Nikos: on Debts" } })]);
    expect(screen.getByRole("link", { name: "Nikos: on Debts" })).toHaveAttribute("href", "/debts");
  });

  it("with a limit says how much of it is used, and turns red only past it", async () => {
    const limit = (id: string, spent: number) => item(id, id, -300, { limit: { spent, of: 300, text: `${id} spent` } });
    open([], [limit("under", 160), limit("exact", 300), limit("past", 300.01)]);
    await toOut();
    const over = (id: string) => /_scaleLimitOver_/.test(screen.getByText(`${id} spent`).className);
    expect([over("under"), over("exact"), over("past")]).toEqual([false, false, true]);
  });
});
