import { describe, it, expect, beforeAll, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import i18n from "../../i18n";
import CategoryPicker from "./CategoryPicker";
import type { Category } from "../../shared/types/IndexTypes";

// R46, the owner's «Α» (2026-12-08): «Συχνές» first, then a line «Όλες · Α–Ω»
// and the rest — none of them twice. Searching shows one list, the frequent
// ones first. No frequent ones: the A–Ω list as before.

const cat = (id: string, name: string): Category => ({ id, name, icon: "•", type: "expense", userId: "u" }) as unknown as Category;
const cats = [cat("a", "Ασφάλεια"), cat("c", "Καφές"), cat("k", "Καύσιμα"), cat("s", "Σούπερ μάρκετ"), cat("t", "Ταξίδια")];

beforeAll(async () => {
  await i18n.changeLanguage("el");
});

const names = (root: HTMLElement) => within(root).getAllByRole("option").map((o) => o.textContent?.replace("•", "").trim());

function open(frequent?: string[]) {
  const onChange = vi.fn();
  render(
    <MemoryRouter>
      <CategoryPicker categories={cats} value="" type="expense" onChange={onChange} manage="link" frequent={frequent} />
    </MemoryRouter>,
  );
  return onChange;
}

describe("the category picker — the frequent ones first", () => {
  it("«Συχνές» in their order, then «Όλες · Α–Ω» with the rest, none twice", () => {
    open(["s", "c"]);
    const frequent = screen.getByRole("group", { name: /Συχνές/ });
    const all = screen.getByRole("group", { name: "Όλες · Α–Ω" });
    expect(names(frequent)).toEqual(["Σούπερ μάρκετ", "Καφές"]);
    expect(names(all)).toEqual(["Ασφάλεια", "Καύσιμα", "Ταξίδια"]);
    // 2 + 3 = the 5 categories, each once.
    expect(screen.getAllByRole("option")).toHaveLength(cats.length);
  });

  it("a tap on a frequent one picks it", async () => {
    const onChange = open(["s"]);
    await userEvent.click(screen.getByRole("option", { name: /Σούπερ μάρκετ/ }));
    expect(onChange).toHaveBeenCalledWith("s", cats[3]);
  });

  it("searching: one list, no line, the frequent ones first", async () => {
    open(["c"]);
    await userEvent.type(screen.getByRole("searchbox"), "κα");
    expect(screen.queryByRole("group")).toBeNull();
    // «κα» finds Καύσιμα and Καφές — Α–Ω puts Καύσιμα first; Καφές, the frequent one, goes ahead of it.
    expect(names(screen.getByRole("listbox"))).toEqual(["Καφές", "Καύσιμα"]);
  });

  it("no frequent ones — a new account: the A–Ω list as it always was", () => {
    open([]);
    expect(screen.queryByRole("group")).toBeNull();
    expect(names(screen.getByRole("listbox"))).toEqual(["Ασφάλεια", "Καύσιμα", "Καφές", "Σούπερ μάρκετ", "Ταξίδια"]);
  });

  it("a frequent id that is not among these categories is left out", () => {
    open(["gone", "c"]);
    expect(names(screen.getByRole("group", { name: /Συχνές/ }))).toEqual(["Καφές"]);
  });
});
