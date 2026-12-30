import { beforeAll, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import i18n from "../../i18n";
import BusinessPage from "./BusinessPage";
import type { Business, BusinessEntry } from "../../shared/types/IndexTypes";

// A closing's window gives way to its form or to the «are you sure»: cancelled, it comes back; deleted, it does not.

const remove = vi.hoisted(() => vi.fn(async () => undefined));
const today = new Date();
const CAFE = { id: "b1", name: "Café", incomeLines: [{ id: "in", name: "Till" }], expenseLines: [] } as unknown as Business;
const CLOSING = { id: "c1", userId: "u", businessId: "b1", date: today, incomes: [{ lineId: "in", amount: 200 }], expenses: [], createdAt: today, updatedAt: today } as unknown as BusinessEntry;
vi.mock("./useBusiness", () => ({
  useBusinesses: () => [[CAFE], () => {}],
  useBusinessEntries: () => ({ data: [CLOSING], isLoading: false }),
  useDeleteClosing: () => ({ mutateAsync: remove }),
  useDeleteBusiness: () => ({ mutateAsync: vi.fn() }),
}));
vi.mock("./ClosingWizard", () => ({ default: ({ onClose }: { onClose: () => void }) => <button onClick={onClose}>give up the form</button> }));
vi.mock("./BusinessWizard", () => ({ default: () => null }));
vi.mock("../../shared/hooks/useHasAccess", () => ({ useAccessState: () => "on" }));
vi.mock("../../shared/hooks/useWorkspaceSetting", () => ({ useWorkspaceMissing: () => false, whenLate: () => {} }));
vi.mock("../accounts/useMoneyAccounts", () => ({ useAccountList: () => [] }));
vi.mock("../transactions/hooks/useTransactions", async (original) => ({ ...(await original<typeof import("../transactions/hooks/useTransactions")>()), useTransactions: () => ({ data: [] }) }));
vi.mock("../../shared/hooks/useCurrencyConverter", () => ({ useCurrencyConverter: () => ({ format: (n: number) => `€${n.toFixed(2)}`, displayCurrency: "EUR", baseCurrency: "EUR" }) }));
vi.mock("react-toastify", async (original) => ({ ...(await original<typeof import("react-toastify")>()), toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("../../shared/hooks/useNarrowScreen", () => ({ useNarrowScreen: () => false }));

beforeAll(async () => void (await i18n.changeLanguage("en")));

/** The closing's own window: the one with «Edit». */
const shown = () => screen.queryAllByRole("dialog").find((d) => within(d).queryByRole("button", { name: "Edit" }));
const closing = () => waitFor(() => { expect(shown()).toBeTruthy(); return shown()!; });

describe("a closing's window", () => {
  it("comes back from its form and from the delete question, and stays away once deleted", async () => {
    render(
      <MemoryRouter initialEntries={["/business?tab=days"]}>
        <BusinessPage />
      </MemoryRouter>,
    );
    await userEvent.click((await screen.findAllByRole("button", { name: /200\.00/ })).at(-1)!);
    await userEvent.click(within(await closing()).getByRole("button", { name: "Edit" }));
    await waitFor(() => expect(shown()).toBeUndefined());
    await userEvent.click(screen.getByText("give up the form"));

    await userEvent.click(within(await closing()).getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(shown()).toBeUndefined());
    await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Cancel" }));
    expect(remove).not.toHaveBeenCalled();

    await userEvent.click(within(await closing()).getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(shown()).toBeUndefined());
    await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: /Delete/ }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(remove).toHaveBeenCalledTimes(1);
  });
});
