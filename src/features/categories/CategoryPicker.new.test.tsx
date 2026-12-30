import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import { useState } from "react";
import { render, screen, within } from "@testing-library/react";
import userEventBase from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import i18n from "../../i18n";
import CategoryPicker from "./CategoryPicker";
import { resetWorkspaceDeviceCache } from "../../shared/hooks/useWorkspaceSetting";
import type { Category } from "../../shared/types/IndexTypes";
import type { ComponentProps } from "react";

// A category made from inside a form is left chosen there, although the form's list does not have it yet; and the picker as
// a goal asks it: a heading of its own, an answer that is no category, «New» as a square.

const api = vi.hoisted(() => ({ id: 0, createCategories: vi.fn(async (...args: unknown[]) => ({ args })) }));
vi.mock("../../firebase/firestore", () => ({ createCategories: api.createCategories, newDocId: () => `new-${++api.id}`, getUser: async () => null, saveWorkspaceValue: async () => {} }));
vi.mock("../../shared/hooks/useAuth", () => ({ useAuth: () => ({ currentUser: { uid: "u1" } }) }));
vi.mock("react-toastify", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const userEvent = userEventBase.setup({ delay: null });
const cat = (id: string, name: string, type: "expense" | "income" = "expense"): Category => ({ id, name, icon: "•", type, userId: "u1", isDefault: false, createdAt: new Date(), updatedAt: new Date() });
const CATS = [cat("fuel", "Fuel"), cat("rent", "Rent"), cat("salary", "Salary", "income"), cat("travel", "Travel")];
const chosen = vi.fn();
const aside = vi.fn();
const OTHER = { icon: "🛟", label: "Just put aside", selected: false, onChoose: aside };

type Props = Partial<ComponentProps<typeof CategoryPicker>>;
/** A form around the picker: it keeps the id it is given, and the list it opened with. */
function Form(props: Props) {
  const [value, setValue] = useState("");
  return (
    <>
      <CategoryPicker
        categories={CATS}
        type="expense"
        value={value}
        onChange={(id, category) => {
          chosen(id, category);
          setValue(id);
        }}
        {...props}
      />
      <output>{value}</output>
    </>
  );
}
const open = (props: Props = {}) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Form {...props} />
    </QueryClientProvider>,
  );

const newOne = () => screen.getByRole("button", { name: "New category" });
const names = (root: HTMLElement) => within(root).getAllByRole("option").map((o) => o.textContent?.replace("•", ""));
/** «New» → its name → what it is used for → Create. */
async function make(name: string, usedFor?: string) {
  await userEvent.click(newOne());
  await userEvent.type(screen.getByPlaceholderText("e.g. Car instalments"), name);
  if (usedFor) await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: usedFor }));
  await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Create" }));
}

beforeAll(async () => {
  window.matchMedia ??= ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
  await i18n.changeLanguage("en");
});
beforeEach(() => {
  resetWorkspaceDeviceCache();
  chosen.mockClear();
  aside.mockClear();
  api.createCategories.mockClear();
});

describe.each(["create", "tile"] as const)("a new category made from the form (%s)", (manage) => {
  it("is the one chosen, as it was written", async () => {
    open({ manage });
    await make("  Climbing ");
    expect(chosen).toHaveBeenCalledTimes(1);
    const [id, category] = chosen.mock.calls[0];
    expect(category).toMatchObject({ id, name: "Climbing", type: "expense", userId: "u1", isDefault: false });
    // The same one the server is given.
    expect(api.createCategories).toHaveBeenCalledWith("u1", expect.objectContaining({ name: "Climbing" }), ["expense"], { expense: id });
    expect(screen.getByRole("status")).toHaveTextContent(id);
  });

  it("used for both: the half this form records is the one chosen", async () => {
    open({ manage });
    await make("Betting", "Both");
    const [id, category] = chosen.mock.calls[0];
    expect(category.type).toBe("expense");
    const ids = api.createCategories.mock.calls[0][3] as Record<string, string>;
    expect(ids.expense).toBe(id);
    expect(ids.income).not.toBe(id);
  });

  it("one already there is taken instead, and none is made", async () => {
    open({ manage });
    await userEvent.click(newOne());
    await userEvent.type(screen.getByPlaceholderText("e.g. Car instalments"), "travel");
    await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Create" }));
    expect(api.createCategories).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: /^Use: .*Travel/ }));
    expect(chosen).toHaveBeenCalledExactlyOnceWith("travel", CATS[3]);
    expect(api.createCategories).not.toHaveBeenCalled();
  });

  it("a hidden one is not offered; asked for by name it is chosen and back on the lists", async () => {
    localStorage.setItem("category-presets", JSON.stringify({ travel: { hidden: true }, fuel: { name: "Gas" } }));
    open({ manage, categories: CATS.map((c) => (c.id === "travel" ? { ...c, hidden: true } : c)) });
    expect(names(document.body)).toEqual(["Fuel", "Rent"]);
    await userEvent.click(newOne());
    await userEvent.type(screen.getByPlaceholderText("e.g. Car instalments"), "travel");
    await userEvent.click(screen.getByRole("button", { name: /^Use: .*Travel/ }));
    expect(chosen).toHaveBeenCalledExactlyOnceWith("travel", expect.objectContaining({ name: "Travel" }));
    expect(JSON.parse(localStorage.getItem("category-presets")!)).toEqual({ fuel: { name: "Gas" } });
    localStorage.clear();
  });

  it("changed his mind: Cancel chooses nothing", async () => {
    open({ manage });
    await userEvent.click(newOne());
    await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Cancel" }));
    expect(chosen).not.toHaveBeenCalled();
    expect(api.createCategories).not.toHaveBeenCalled();
  });
});

describe("the picker as a goal asks it", () => {
  const asked: Props = { manage: "tile", frequent: ["travel"], topTitle: "Usual ones for goals", other: OTHER };

  it("the usual ones under their own heading with the other answer beside them, then «New» and the rest", () => {
    open(asked);
    const usual = screen.getByRole("group", { name: "Usual ones for goals" });
    expect(names(usual)).toEqual(["Travel", "🛟Just put aside"]);
    const all = screen.getByRole("group", { name: "All · A–Z" });
    expect(names(all)).toEqual(["Fuel", "Rent"]);
    expect(within(all).getByRole("button", { name: "New category" })).toHaveTextContent("New");
    expect(all.querySelector("button")).toBe(newOne());
    expect(screen.getAllByRole("button", { name: "New category" })).toHaveLength(1);
    expect(screen.queryByText("Frequent")).toBeNull();
  });

  it("the other answer says it was picked, and is shown so — it is no category", async () => {
    open({ ...asked, other: { ...OTHER, selected: true } });
    expect(screen.getByRole("option", { selected: true })).toHaveTextContent("Just put aside");
    await userEvent.click(screen.getByRole("option", { name: /Just put aside/ }));
    expect(aside).toHaveBeenCalledTimes(1);
    expect(chosen).not.toHaveBeenCalled();
  });

  it("with no usual ones the other answer is still offered", () => {
    open({ ...asked, frequent: [] });
    expect(names(screen.getByRole("group", { name: "Usual ones for goals" }))).toEqual(["🛟Just put aside"]);
  });

  it("every category a usual one: «New» is still there, under «All»", () => {
    open({ ...asked, frequent: ["fuel", "rent", "travel"] });
    expect(within(screen.getByRole("group", { name: "All · A–Z" })).getByRole("button")).toBe(newOne());
  });

  it("searching: only what matches, one list, «New» first there too — a tap picks it", async () => {
    open(asked);
    await userEvent.type(screen.getByRole("searchbox"), "r");
    expect(screen.queryByRole("group")).toBeNull();
    // Travel, a usual one, goes before Rent.
    expect(names(screen.getByRole("listbox"))).toEqual(["Travel", "Rent"]);
    expect(screen.getByRole("listbox").querySelector("button")).toBe(newOne());
    await userEvent.click(screen.getByRole("option", { name: /Rent/ }));
    expect(chosen).toHaveBeenCalledWith("rent", CATS[1]);
  });

  it("nothing matches: it says so, and one can be made there and then", async () => {
    open(asked);
    await userEvent.type(screen.getByRole("searchbox"), "climb");
    expect(screen.getByText("No category matches.")).toBeInTheDocument();
    expect(screen.queryByRole("option")).toBeNull();
    await make("Climbing");
    expect(chosen.mock.calls[0][1]).toMatchObject({ name: "Climbing" });
  });
});
