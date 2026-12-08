import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PAGE_ICONS, pageIconFor } from "./pageIcons";
import { PageHeader } from "../components/PageHeader";

// R18 (owner's «Α», 2026-12-08): the square «+» of a page wears its section's
// icon — the menu's own, from one place — with a small «+» on its corner.

describe("pageIconFor — the section an address is in", () => {
  it.each([
    ["/bills", "/bills"],
    ["/bills/manage", "/bills"],
    ["/incomes/all", "/incomes"],
    ["/goals", "/goals"],
    ["/investments", "/investments"],
    ["/accounts", "/accounts"],
    ["/debts", "/debts"],
    ["/debts/person/abc123", "/debts"],
    ["/planner", "/planner"],
    ["/budgets", "/budgets"],
    ["/business", "/business"],
    ["/business/manage", "/business"],
    ["/names/payees", "/names/payees"],
    ["/names/categories", "/names/categories"],
    ["/", "/"],
  ] as const)("%s → %s's icon", (pathname, section) => {
    expect(pageIconFor(pathname)).toBe(PAGE_ICONS[section]);
  });

  it("an address that only starts with the same letters is not that section", () => {
    expect(pageIconFor("/billsomething")).toBeUndefined();
    expect(pageIconFor("/settings")).toBeUndefined();
  });

  it("the menu draws every section from the same table — no icon of its own beside it", () => {
    const sidebar = readFileSync(join(__dirname, "..", "..", "features", "layout", "Sidebar.tsx"), "utf8");
    for (const path of Object.keys(PAGE_ICONS)) expect(sidebar).toContain(`PAGE_ICONS["${path}"]`);
  });
});

describe("the square «+» in a page's header", () => {
  const header = (path: string) =>
    render(
      <MemoryRouter initialEntries={[path]}>
        <PageHeader title="Πάγια" addLabel="Νέο πάγιο" onAdd={() => {}} />
      </MemoryRouter>,
    );

  it("wears the page's icon with a «+» badge, and keeps its words", () => {
    header("/bills");
    const button = screen.getByRole("button", { name: "Νέο πάγιο" });
    // Two pictures: the section's icon and the badge's plus.
    expect(button.querySelectorAll("svg")).toHaveLength(2);
    expect(button.querySelector("[class*=badge]")).not.toBeNull();
  });

  it("a page outside every section keeps the bare «+»", () => {
    header("/settings");
    const button = screen.getByRole("button", { name: "Νέο πάγιο" });
    expect(button.querySelectorAll("svg")).toHaveLength(1);
    expect(button.querySelector("[class*=badge]")).toBeNull();
  });
});
