import { describe, it, expect, vi, beforeAll, beforeEach, afterAll } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEventBase from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import i18n from "../../../i18n";
import ThisTimeSheet from "./ThisTimeSheet";
import IncomesPage from "../IncomesPage";
import { makeFormats } from "../incomeText";
import { resolveIncomes, type Income, type IncomeContext } from "../incomesUtils";

// «This time…»: another day, another amount or not at all, for one time only.

const api = vi.hoisted(() => ({ rate: 1, user: {} as Record<string, unknown>, saveWorkspaceValue: vi.fn() }));
vi.mock("../../../firebase/firestore", () => ({
  getUser: () => Promise.resolve(api.user),
  saveWorkspaceValue: (...args: unknown[]) => {
    api.saveWorkspaceValue(...args);
    return Promise.resolve();
  },
  getTransactions: () => Promise.resolve([]),
  getCategories: () => Promise.resolve([]),
}));
vi.mock("../../../shared/hooks/useAuth", () => ({ useAuth: () => ({ currentUser: { uid: "u1" } }) }));
vi.mock("../../../shared/hooks/useCurrencyConverter", async (original) => ({
  ...(await original<typeof import("../../../shared/hooks/useCurrencyConverter")>()),
  useCurrencyConverter: () => ({
    baseCurrency: "EUR",
    displayCurrency: api.rate === 1 ? "EUR" : "USD",
    convert: (n: number) => n * api.rate,
    convertToBase: (n: number) => n / api.rate,
    format: (n: number) => `€${n.toFixed(2)}`,
  }),
}));
vi.mock("../../../shared/components/DateField", () => ({
  DateField: ({ value, onChange }: { value: string; onChange: (v: string) => void }) => <input aria-label="day" value={value} onChange={(e) => onChange(e.target.value)} />,
}));

const userEvent = userEventBase.setup({ delay: null });
const NOW = new Date(2026, 8, 24, 10); // Thursday 24 September 2026
const salary: Income = { id: "sal", name: "Salary", kind: "salary", amount: 1450, frequency: "monthly", day: 30, start: "2026-09" };
const KEY = "income:sal:2026-09-30";

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  window.matchMedia = ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false })) as unknown as typeof window.matchMedia;
  await i18n.changeLanguage("en");
});
afterAll(() => {
  vi.useRealTimers();
});
beforeEach(() => {
  localStorage.clear();
  api.rate = 1;
  api.saveWorkspaceValue.mockClear();
});

function open(ctx: Partial<IncomeContext> = {}, income = salary, month = 8) {
  const [status] = resolveIncomes([income], { transactions: [], now: NOW, ...ctx }, new Date(2026, month, 1), new Date(2026, month + 1, 0));
  const said = { onSay: vi.fn(), onArrive: vi.fn(), onClose: vi.fn() };
  render(<ThisTimeSheet income={income} status={status} override={ctx.overrides?.[status.key]} formatCurrency={(n) => `€${n.toFixed(2)}`} f={makeFormats("en")} {...said} />);
  return { status, ...said };
}
const press = (name: string | RegExp) => userEvent.click(screen.getByRole("button", { name }));

describe("this time only", () => {
  it("says which time it speaks about, and that the ones after stay", () => {
    open();
    expect(screen.getByText("Salary · this time")).toBeInTheDocument();
    expect(screen.getByText(/30 Sep 2026 · €1450\.00/)).toBeInTheDocument();
    expect(screen.getByText(/The ones after stay as they are/)).toBeInTheDocument();
  });

  it("it won't come: said about this time, and the sheet goes", async () => {
    const { onSay, onClose } = open();
    await press("It won't come this time");
    expect(onSay).toHaveBeenCalledExactlyOnceWith(KEY, { state: "skipped" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("another day: the day it has already is nothing to save, an empty one is refused, a new one is kept", async () => {
    const { onSay, onClose } = open();
    await press("It will come on another day");
    const day = screen.getByLabelText("day");
    expect(day).toHaveValue("2026-09-30");
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
    expect(screen.getByText("Nothing has changed")).toBeInTheDocument();

    await userEvent.clear(day);
    expect(screen.queryByText("Date is required")).not.toBeInTheDocument();
    await press("Save");
    expect(screen.getByText("Date is required")).toBeInTheDocument();
    expect(onSay).not.toHaveBeenCalled();

    await userEvent.type(day, "2026-10-02");
    await press("Save");
    expect(onSay).toHaveBeenCalledExactlyOnceWith(KEY, { date: "2026-10-02" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("«‹» goes back to the choices, which have none themselves", async () => {
    const { onClose } = open();
    expect(screen.queryByRole("button", { name: "Back" })).toBeNull();
    await press("It will come on another day");
    await press("Back");
    expect(screen.getByRole("button", { name: "It won't come this time" })).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("another amount: the same, none and zero are not saved; 1500,50 is", async () => {
    const { onSay } = open();
    await press("A different amount this time");
    const amount = screen.getByLabelText("A different amount this time");
    expect(amount).toHaveValue("1450");
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();

    await userEvent.clear(amount);
    await press("Save");
    expect(screen.getByText("Amount is required")).toBeInTheDocument();
    await userEvent.type(amount, "0");
    await press("Save");
    expect(screen.getByText("Must be greater than 0")).toBeInTheDocument();
    expect(onSay).not.toHaveBeenCalled();

    await userEvent.clear(amount);
    await userEvent.type(amount, "1500,50");
    await press("Save");
    expect(onSay).toHaveBeenCalledExactlyOnceWith(KEY, { amount: 1500.5 });
  });

  it("read in dollars, the amount is typed in dollars and kept in euros", async () => {
    api.rate = 1.25;
    const { onSay } = open();
    await press("A different amount this time");
    const amount = screen.getByLabelText("A different amount this time");
    expect(amount).toHaveValue("1812.5"); // 1450 × 1.25
    await userEvent.clear(amount);
    await userEvent.type(amount, "2000");
    await press("Save");
    expect(onSay).toHaveBeenCalledWith(KEY, { amount: 1600 }); // 2000 ÷ 1.25
  });
});

describe("what it offers", () => {
  it("«Arrived» within ten days of its day, handing the time on", async () => {
    const { onArrive, onClose, onSay, status } = open();
    await press("Arrived");
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onArrive).toHaveBeenCalledExactlyOnceWith(salary, status);
    expect(onSay).not.toHaveBeenCalled();
  });

  it("no «Arrived» on one five weeks away", () => {
    open({}, salary, 9);
    expect(screen.queryByRole("button", { name: "Arrived" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "It won't come this time" })).toBeInTheDocument();
  });

  it("taking it back only where something was said — and it is taken back whole", async () => {
    const { onSay } = open({ overrides: { [KEY]: { state: "skipped" } } });
    await press("Forget what I said for this time");
    expect(onSay).toHaveBeenCalledExactlyOnceWith(KEY, undefined);
  });

  it("nothing to take back where nothing was said", () => {
    open();
    expect(screen.queryByRole("button", { name: /Forget/ })).not.toBeInTheDocument();
  });
});

describe("a day said, then an amount", () => {
  const sayAmount = async () => {
    api.user = { workspace: { incomes: [salary], "planner-occurrences": { [KEY]: { date: "2026-10-05" } } }, baseCurrency: "EUR", currency: "EUR" };
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter>
          <IncomesPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    await userEvent.click(await screen.findByRole("button", { name: "Salary: actions" }));
    await userEvent.click(screen.getByRole("menuitem", { name: "This time…" }));
    const sheet = within(screen.getByRole("dialog"));
    expect(sheet.getByText(/5 Oct 2026/)).toBeInTheDocument();
    await userEvent.click(sheet.getByRole("button", { name: "A different amount this time" }));
    const amount = sheet.getByLabelText("A different amount this time");
    await userEvent.clear(amount);
    await userEvent.type(amount, "1600");
    await userEvent.click(sheet.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(api.saveWorkspaceValue).toHaveBeenCalled(), { timeout: 3000 });
    return (api.saveWorkspaceValue.mock.lastCall as unknown[])[2] as Record<string, unknown>;
  };

  it("keeps the amount", async () => {
    expect((await sayAmount())[KEY]).toMatchObject({ amount: 1600 });
  }, 20_000);

  it("keeps the moved day too", async () => {
    expect((await sayAmount())[KEY]).toEqual({ date: "2026-10-05", amount: 1600 });
  }, 20_000);
});
