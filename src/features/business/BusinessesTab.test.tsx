import { describe, it, expect, vi, beforeAll, afterEach } from "vitest";
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import i18n from "../../i18n";
import { BusinessesTab, DeleteBusinessModal, FirstBusinessInvite } from "./BusinessesTab";
import { BUSINESSES_MAX } from "./businessKeys";
import type { Business, BusinessEntry } from "../../shared/types/IndexTypes";

// «My businesses»: a card each, the invitation when there is none, and what
// deleting one takes with it.

const euro = (n: number) => `€${n.toFixed(2)}`;
const cafe: Business = { id: "cafe", name: "Café", incomeLines: [{ id: "till", name: "Till" }, { id: "cat", name: "Catering", removed: true }], expenseLines: [{ id: "rent", name: "Rent" }, { id: "milk", name: "Milk" }] };
const stall: Business = { id: "stall", name: "Stall", incomeLines: [{ id: "box", name: "Cash box" }], expenseLines: [{ id: "van", name: "Van", removed: true }] };

let n = 0;
const closing = (businessId: string, income: number, cost: number, linked = true): BusinessEntry =>
  ({ id: `e${++n}`, userId: "u", businessId, date: new Date(2026, 9, n), incomes: [{ lineId: "x", amount: income }], expenses: [{ lineId: "y", amount: cost }], ...(linked ? { linkedTransactionId: `t${n}` } : {}), createdAt: new Date(), updatedAt: new Date() }) as BusinessEntry;
// Café: +372.20, +49.90, −150.30 with a record each, and a day at zero with none. The stall: +20.
const ENTRIES = [closing("cafe", 512.3, 140.1), closing("cafe", 80.1, 30.2), closing("cafe", 50, 200.3), closing("cafe", 40, 40, false), closing("stall", 20, 0)];

const online = (value: boolean) => Object.defineProperty(navigator, "onLine", { value, configurable: true });
beforeAll(async () => {
  window.matchMedia = ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
  await i18n.changeLanguage("en");
});
afterEach(() => online(true));

const open = (businesses: Business[], entries = ENTRIES) => {
  const said = { onAdd: vi.fn(), onEdit: vi.fn(), onDelete: vi.fn() };
  render(<BusinessesTab businesses={businesses} entries={entries} {...said} />);
  return said;
};
const card = (name: string) => screen.getByRole("heading", { name }).closest("li")!;
const menu = async (name: string) => {
  await userEvent.click(screen.getByRole("button", { name: `Actions for «${name}»` }));
  return within(await screen.findByRole("menu"));
};

describe("the cards", () => {
  it("each with its own closings counted and the lines it has now", () => {
    open([cafe, stall]);
    expect(card("Café")).toHaveTextContent("4 closings");
    expect(card("Stall")).toHaveTextContent("1 closing");
    const lines = (name: string) => within(card(name)).getAllByRole("list").map((ul) => within(ul).getAllByRole("listitem").map((li) => li.textContent));
    // «Catering» was taken off.
    expect(lines("Café")).toEqual([["Till"], ["Rent", "Milk"]]);
    expect(lines("Stall")).toEqual([["Cash box"]]);
    expect(card("Stall")).toHaveTextContent("No expense lines yet");
  });

  it("Edit and Delete hand over that business", async () => {
    const { onEdit, onDelete } = open([cafe, stall]);
    await userEvent.click((await menu("Stall")).getByRole("menuitem", { name: "Edit" }));
    expect(onEdit).toHaveBeenCalledExactlyOnceWith(stall);
    await userEvent.click((await menu("Café")).getByRole("menuitem", { name: "Delete" }));
    expect(onDelete).toHaveBeenCalledExactlyOnceWith(cafe);
  });

  it("offline neither can be done", async () => {
    online(false);
    const { onEdit, onDelete } = open([cafe]);
    const items = await menu("Café");
    for (const name of ["Edit", "Delete"]) await userEvent.click(items.getByRole("menuitem", { name }), { pointerEventsCheck: 0 });
    expect(onEdit).not.toHaveBeenCalled();
    expect(onDelete).not.toHaveBeenCalled();
  });

  it("says when there are as many as there can be, and not one before", () => {
    const many = Array.from({ length: BUSINESSES_MAX }, (_, i) => ({ ...stall, id: `b${i}`, name: `Stall ${i}` }));
    const { unmount } = render(<BusinessesTab businesses={many.slice(1)} entries={[]} onAdd={vi.fn()} onEdit={vi.fn()} onDelete={vi.fn()} />);
    expect(screen.queryByText(/You've reached/)).not.toBeInTheDocument();
    unmount();
    open(many, []);
    expect(screen.getByText(`You've reached ${BUSINESSES_MAX} businesses.`)).toBeInTheDocument();
  });
});

describe("before there is any", () => {
  it("invites to make the first", async () => {
    const { onAdd } = open([], []);
    expect(screen.getByText("Set up your first business")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /New business/ }));
    expect(onAdd).toHaveBeenCalledTimes(1);
  });

  it("offline it cannot be made, and the button says why", () => {
    online(false);
    open([], []);
    expect(screen.getByRole("button", { name: /New business/ })).toBeDisabled();
    expect(screen.getByRole("button", { name: /New business/ })).toHaveAttribute("title", "Changing this waits for a connection.");
  });

  it("on the main page it also leads to where businesses are kept", () => {
    render(
      <MemoryRouter>
        <FirstBusinessInvite onAdd={vi.fn()} manageLink />
      </MemoryRouter>,
    );
    expect(screen.getByRole("link")).toHaveAttribute("href", "/business/manage");
  });
});

describe("deleting a business", () => {
  const ask = (business: Business, entries = ENTRIES, onConfirm: () => void | Promise<unknown> = vi.fn()) => {
    const onClose = vi.fn();
    render(<DeleteBusinessModal business={business} entries={entries} busy={false} formatCurrency={euro} onConfirm={onConfirm} onClose={onClose} />);
    return { onConfirm, onClose, dialog: screen.getByRole("dialog") };
  };

  it("counts everything that goes with it: its closings, its records, and their profits and losses apart", async () => {
    const { dialog, onConfirm } = ask(cafe);
    expect(dialog).toHaveTextContent("The business “Café” will be deleted.");
    expect(dialog).toHaveTextContent("With it go 4 day's closings.");
    // The day at zero wrote no record.
    expect(dialog).toHaveTextContent("And 3 records from your money:");
    // 372.20 + 49.90, and 150.30; the stall's 20 is not in it.
    expect(within(dialog).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["profits of +€422.10 that came in", "losses of −€150.30 that went out"]);
    await userEvent.click(screen.getByRole("button", { name: "Delete all" }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it("names no losses where there were none", () => {
    const { dialog } = ask(stall);
    expect(dialog).toHaveTextContent("With it goes 1 day's closing.");
    expect(within(dialog).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["profits of +€20.00 that came in"]);
  });

  it("one never used goes alone", () => {
    const { dialog } = ask({ ...stall, id: "new" });
    expect(dialog).not.toHaveTextContent(/closing|records/);
    expect(screen.getByRole("button", { name: "Delete" })).toBeInTheDocument();
  });

  it("runs once, and cannot be closed until it answers", async () => {
    let answer!: () => void;
    const { onConfirm, onClose } = ask(cafe, ENTRIES, vi.fn(() => new Promise<void>((resolve) => (answer = resolve))));
    await userEvent.dblClick(screen.getByRole("button", { name: "Delete all" }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();
    await userEvent.keyboard("{Escape}");
    expect(onClose).not.toHaveBeenCalled();
    await act(async () => answer());
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("waits for a connection, and says so", () => {
    online(false);
    const { dialog } = ask(cafe);
    expect(screen.getByRole("button", { name: "Delete all" })).toBeDisabled();
    expect(dialog).toHaveTextContent("Deleting waits for a connection");
  });
});
