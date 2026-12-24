import { describe, it, expect, beforeAll, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18n from "../../i18n";
import { SelectField, type SelectOption } from "./SelectField";

// The app's one select (R68): opens a list, finds by the shared search (accents and Greeklish never matter),
// picks with a click or the keyboard, and says nothing when nothing matches.

const CARDS: SelectOption[] = [
  { value: "alpha", label: "Alpha Bank", hint: "5.992,86 €", group: "Κάρτες" },
  { value: "viva", label: "Viva Wallet", hint: "414,25 €", group: "Κάρτες" },
  { value: "piraeus", label: "Πειραιώς Ταμιευτήριο", hint: "6.390,00 €", group: "Κάρτες" },
  { value: "cash", label: "Πορτοφόλι", group: "Μετρητά" },
];

beforeAll(async () => {
  window.matchMedia = ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false })) as unknown as typeof window.matchMedia;
  await i18n.changeLanguage("en");
});

describe("SelectField", () => {
  it("shows the chosen option and opens its list grouped", async () => {
    const user = userEvent.setup();
    render(<SelectField label="Card" options={CARDS} value="viva" onChange={() => {}} />);
    const field = screen.getByRole("button", { name: /Card/ });
    expect(field).toHaveTextContent("Viva Wallet");
    await user.click(field);
    const list = screen.getByRole("listbox");
    expect(within(list).getByRole("group", { name: "Μετρητά" })).toBeInTheDocument();
    expect(within(list).getByRole("option", { name: /Viva Wallet/ })).toHaveAttribute("aria-selected", "true");
  });

  it("picks with a click and closes", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<SelectField label="Card" options={CARDS} value="viva" onChange={onChange} />);
    await user.click(screen.getByRole("button", { name: /Card/ }));
    await user.click(screen.getByRole("option", { name: /Πορτοφόλι/ }));
    expect(onChange).toHaveBeenCalledWith("cash");
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("finds without accents and in Greeklish, and says when nothing matches", async () => {
    const user = userEvent.setup();
    render(<SelectField label="Card" options={CARDS} value="alpha" onChange={() => {}} searchable />);
    await user.click(screen.getByRole("button", { name: /Card/ }));
    const search = screen.getByRole("searchbox");
    await user.type(search, "peiraios");
    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual([expect.stringContaining("Πειραιώς")]);
    await user.clear(search);
    await user.type(search, "zzz");
    expect(screen.queryAllByRole("option")).toHaveLength(0);
    expect(screen.getByText(i18n.t("common.noMatches"))).toBeInTheDocument();
  });

  it("moves with the arrows, picks with Enter, closes with Escape", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<SelectField label="Card" options={CARDS} value="alpha" onChange={onChange} />);
    await user.click(screen.getByRole("button", { name: /Card/ }));
    await user.keyboard("{ArrowDown}{Enter}");
    expect(onChange).toHaveBeenCalledWith("viva");
    await user.click(screen.getByRole("button", { name: /Card/ }));
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("listbox")).toBeNull();
  });
});
