import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import i18n from "../../i18n";
import { NewClosingPage } from "./NewClosingPage";
import type { Business } from "../../shared/types/IndexTypes";

// R13: «Νέο κλείσιμο» with no business yet. Its «Νέα δουλειά» opened the list
// of businesses with nothing open; now the business's wizard opens on the page
// itself, and once a business exists the closing wizard is what the page shows.

const store = vi.hoisted(() => ({ businesses: [] as Business[] }));

vi.mock("./useBusiness", () => ({
  useBusinesses: () => [store.businesses, () => {}],
  newBusinessId: () => "biz-new",
  newLineId: () => "line-1",
}));
vi.mock("./ClosingWizard", () => ({ default: () => <p>closing wizard</p> }));
vi.mock("../../shared/hooks/useHasAccess", () => ({ useAccessState: () => "on" }));
vi.mock("../../shared/hooks/useWorkspaceSetting", () => ({ useWorkspaceMissing: () => false }));
vi.mock("../../shared/hooks/useCurrencyConverter", () => ({
  useCurrencyConverter: () => ({ format: (n: number) => `€${n.toFixed(2)}`, displayCurrency: "EUR", baseCurrency: "EUR" }),
}));
vi.mock("react-toastify", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

beforeAll(async () => {
  await i18n.changeLanguage("en");
});

beforeEach(() => {
  store.businesses = [];
});

const page = () =>
  render(
    <MemoryRouter initialEntries={["/business/new"]}>
      <Routes>
        <Route path="/business/new" element={<NewClosingPage />} />
        <Route path="/business/manage" element={<p>my businesses</p>} />
      </Routes>
    </MemoryRouter>,
  );

describe("«New closing» with no business yet", () => {
  it("«New business» opens the business's wizard right there, not the list", async () => {
    page();
    await userEvent.click(screen.getByRole("button", { name: /New business/ }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: /Name/ })).toBeInTheDocument();
    expect(screen.queryByText("my businesses")).toBeNull();
  });

  it("closing the wizard leaves the invitation where it was", async () => {
    page();
    await userEvent.click(screen.getByRole("button", { name: /New business/ }));
    await userEvent.click(screen.getByRole("button", { name: /Cancel/ }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("button", { name: /New business/ })).toBeInTheDocument();
  });

  it("with a business, the page is the closing wizard", () => {
    store.businesses = [{ id: "b1", name: "Kiosk", incomeLines: [{ id: "l1", name: "Sales" }], expenseLines: [] }];
    page();
    expect(screen.getByText("closing wizard")).toBeInTheDocument();
  });
});
