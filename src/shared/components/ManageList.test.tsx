import { beforeAll, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18n from "../../i18n";
import { ManageList, type ManageGroup } from "./ManageList";

beforeAll(async () => {
  await i18n.changeLanguage("en");
});

const groups: ManageGroup[] = [
  {
    key: "on",
    title: "Active",
    items: [
      { id: "rent", name: "Rent", icon: "🏠", meta: "day 1 of the month", active: true },
      { id: "power", name: "Power", icon: "💡", meta: "every 2 months", active: true, tag: "Fixed" },
    ],
  },
  { key: "off", title: "Inactive", items: [{ id: "gym", name: "Gym", icon: "🏋️", meta: "day 5 of the month", active: false, offTag: "Paused" }] },
  { key: "none", title: "Archived", items: [] },
];

function open(props: Partial<React.ComponentProps<typeof ManageList>> = {}) {
  const calls = { onEdit: vi.fn(), onDelete: vi.fn(), onToggle: vi.fn() };
  render(<ManageList groups={groups} {...calls} {...props} />);
  return calls;
}

describe("ManageList", () => {
  it("each group says its name and how many it holds; an empty one is not drawn", () => {
    open({ hint: "Tap one to change it." });
    const active = screen.getByRole("region", { name: "Active" });
    expect(active).toHaveTextContent("Active · 2");
    expect(within(active).getAllByRole("listitem")).toHaveLength(2);
    expect(screen.queryByRole("region", { name: "Archived" })).toBeNull();
    expect(screen.getByText("Tap one to change it.")).toBeInTheDocument();
  });

  it("a row says when it comes and what is said of it", () => {
    open();
    const [, power, gym] = screen.getAllByRole("listitem");
    expect(power).toHaveTextContent("Fixed");
    expect(power).toHaveTextContent("every 2 months");
    expect(gym).toHaveTextContent("Paused");
  });

  it("the row and its ⋮ open the edit, the ⋮ asks to delete — of that one, and never both", async () => {
    const calls = open();
    await userEvent.click(screen.getByRole("button", { name: "Edit: Power" }));
    expect(calls.onEdit).toHaveBeenCalledExactlyOnceWith("power");
    calls.onEdit.mockClear();
    await userEvent.click(screen.getByRole("button", { name: "Actions for “Power”" }));
    expect(calls.onEdit).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("menuitem", { name: "Edit" }));
    expect(calls.onEdit).toHaveBeenCalledExactlyOnceWith("power");
    expect(calls.onDelete).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Actions for “Gym”" }));
    await userEvent.click(screen.getByRole("menuitem", { name: "Delete" }));
    expect(calls.onDelete).toHaveBeenCalledExactlyOnceWith("gym");
    expect(calls.onEdit).toHaveBeenCalledTimes(1);
  });

  it("the switch shows what is on and asks for the other, without opening the row", async () => {
    const calls = open();
    expect(screen.getByRole("switch", { name: "Active: Rent" })).toBeChecked();
    expect(screen.getByRole("switch", { name: "Active: Gym" })).not.toBeChecked();
    await userEvent.click(screen.getByRole("switch", { name: "Active: Rent" }));
    await userEvent.click(screen.getByRole("switch", { name: "Active: Gym" }));
    expect(calls.onToggle.mock.calls).toEqual([
      ["rent", false],
      ["gym", true],
    ]);
    expect(calls.onEdit).not.toHaveBeenCalled();
  });

  it("no switch where the list cannot change it, or the item has no on and off", () => {
    const { unmount } = render(<ManageList groups={groups} onEdit={vi.fn()} onDelete={vi.fn()} />);
    expect(screen.queryByRole("switch")).toBeNull();
    unmount();
    open({ groups: [{ key: "g", title: "All", items: [{ id: "x", name: "X", icon: "•", meta: "" }] }] });
    expect(screen.queryByRole("switch")).toBeNull();
  });

  it("offline deleting is shut and says why, and editing still works", async () => {
    const calls = open({ deleteLocked: true, deleteReason: "Needs a connection" });
    await userEvent.click(screen.getByRole("button", { name: "Actions for “Rent”" }));
    const bin = screen.getByRole("menuitem", { name: "Delete" });
    expect(bin).toBeDisabled();
    expect(bin).toHaveAttribute("title", "Needs a connection");
    await userEvent.click(bin);
    expect(calls.onDelete).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("menuitem", { name: "Edit" }));
    expect(calls.onEdit).toHaveBeenCalledWith("rent");
  });
});
