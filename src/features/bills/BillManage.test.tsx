import { describe, it, expect, vi, beforeAll } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18n from "../../i18n";
import { BillManage } from "./BillManage";
import type { BillWithStatus, Category } from "../../shared/types/IndexTypes";

// «Πάγια › Διαχείριση»: every bill by name, no figures, each to edit or delete.

const NOW = new Date(2026, 8, 16, 10, 0); // 16 September 2026

const bill = (id: string, name: string, extra: Partial<BillWithStatus> = {}): BillWithStatus =>
  ({ id, userId: "u1", name, amount: 10, categoryId: "c1", frequency: "monthly", dueDay: 20, isActive: true, ...extra }) as BillWithStatus;

const BILLS = [
  bill("n", "Netflix"),
  bill("a", "Car insurance", { frequency: "yearly", dueMonth: 2, dueDay: 10, amount: 400 }),
  bill("g", "Gym", { pause: { from: "2026-08", to: "2026-12" } }),
  bill("o", "Old phone", { isActive: false }),
  bill("l", "Later", { startsOn: "2026-11" }),
  bill("w", "Cleaner", { frequency: "weekly", dueDay: 1 }),
];
const categoryFor = (): Category => ({ id: "c1", name: "Fun", icon: "🎬" }) as Category;

beforeAll(async () => {
  await i18n.changeLanguage("en");
});

const renderList = (props: Partial<Parameters<typeof BillManage>[0]> = {}) => {
  const onEdit = vi.fn();
  const onDelete = vi.fn();
  const onToggle = vi.fn();
  render(<BillManage bills={BILLS} categoryFor={categoryFor} now={NOW} onEdit={onEdit} onDelete={onDelete} onToggle={onToggle} {...props} />);
  return { onEdit, onDelete, onToggle };
};

describe("the bills' manage list", () => {
  it("lists the running bills, then the resting ones, then the inactive ones, each alphabetical, with no amounts", () => {
    renderList();
    expect(screen.getByText("6 bills. Tap one to change it.")).toBeInTheDocument();
    const names = (region: string) =>
      within(screen.getByRole("region", { name: region }))
        .getAllByRole("button", { name: /^Edit: / })
        .map((b) => b.getAttribute("aria-label"));
    // The running ones by name, then the ones resting this period (paused, not begun), by name.
    expect(names("Active")).toEqual(["Edit: Car insurance", "Edit: Cleaner", "Edit: Netflix", "Edit: Gym", "Edit: Later"]);
    expect(names("Inactive")).toEqual(["Edit: Old phone"]);
    // Not a figure on the page.
    expect(document.body.textContent).not.toMatch(/€|\d+[.,]\d\d/);
  });

  it("says when each falls, and tags whatever is not running", () => {
    renderList();
    const row = (name: string) => screen.getByRole("button", { name: `Edit: ${name}` });
    expect(row("Netflix")).toHaveTextContent("Monthly · day 20 of the month");
    expect(row("Car insurance")).toHaveTextContent(/Yearly · 10 Mar/);
    expect(row("Cleaner")).toHaveTextContent("Weekly · every Monday");
    expect(row("Gym")).toHaveTextContent("paused");
    expect(row("Later")).toHaveTextContent(/Starts Nov/);
    expect(row("Netflix")).not.toHaveTextContent(/paused|stopped|Starts/);
    // Off is said by its group and its switch, not by a tag as well.
    expect(row("Old phone")).toHaveTextContent(/^🎬Old phoneMonthly · day 20 of the month$/);
  });

  it("opens the edit from the row or its ⋮, and hands the bill to delete on to be asked about", async () => {
    const { onEdit, onDelete } = renderList();
    await userEvent.click(screen.getByRole("button", { name: "Edit: Netflix" }));
    await userEvent.click(screen.getByRole("button", { name: "Actions for “Netflix”" }));
    await userEvent.click(screen.getByRole("menuitem", { name: "Edit" }));
    expect(onEdit).toHaveBeenCalledTimes(2);
    expect(onEdit.mock.calls.every(([b]) => b.id === "n")).toBe(true);
    await userEvent.click(screen.getByRole("button", { name: "Actions for “Gym”" }));
    await userEvent.click(screen.getByRole("menuitem", { name: "Delete" }));
    expect(onDelete).toHaveBeenCalledWith(expect.objectContaining({ id: "g" }));
  });

  it("switches a bill on or off from its own row, and shows which it is", async () => {
    const { onToggle } = renderList();
    expect(screen.getByRole("switch", { name: "Active: Netflix" })).toBeChecked();
    expect(screen.getByRole("switch", { name: "Active: Old phone" })).not.toBeChecked();
    await userEvent.click(screen.getByRole("switch", { name: "Active: Netflix" }));
    expect(onToggle).toHaveBeenLastCalledWith(expect.objectContaining({ id: "n" }), false);
    await userEvent.click(screen.getByRole("switch", { name: "Active: Old phone" }));
    expect(onToggle).toHaveBeenLastCalledWith(expect.objectContaining({ id: "o" }), true);
  });

  it("keeps deleting shut while it is locked, saying why", async () => {
    renderList({ deleteLocked: true, deleteReason: "Offline" });
    await userEvent.click(screen.getByRole("button", { name: "Actions for “Gym”" }));
    const bin = screen.getByRole("menuitem", { name: "Delete" });
    expect(bin).toBeDisabled();
    expect(bin).toHaveAttribute("title", "Offline");
  });
});
