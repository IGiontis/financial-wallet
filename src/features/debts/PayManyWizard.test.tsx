import { useState } from "react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import i18n from "../../i18n";
import { checkLines, checkRows, checkText } from "../../test/formCheck";
import type { Debt } from "../../shared/types/IndexTypes";
import { toISODay } from "../../shared/utils/dates";
import type { GapWrites } from "../accounts/gapRecords";
import { computeDebtStatus } from "./debtsUtils";
import { payableTogether } from "./payMany";
import PayManyWizard from "./PayManyWizard";

// The four steps of one payment over many debts: what each asks, what it refuses and says, and what Save sends.

const device = vi.hoisted(() => ({ accounts: [] as { id: string; name: string; kind: "bank" | "cash"; main?: boolean }[], alpha: 5000, refuse: false }));
vi.mock("../accounts/useMoneyAccounts", () => ({
  useAccountList: () => device.accounts,
  useMoneyAccounts: () => ({ accounts: device.accounts, latest: { at: new Date(2026, 9, 1), checkIn: { id: "r", at: new Date(2026, 9, 1).toISOString(), amounts: { alpha: device.alpha, cash: 20 } } }, transactions: [], checkIns: [] }),
}));
vi.mock("../../shared/hooks/useCurrencyConverter", () => ({ useCurrencyConverter: () => ({ baseCurrency: "EUR", format: (n: number) => `€${n.toFixed(2)}` }) }));
vi.mock("../../shared/components/DateField", () => ({
  DateField: ({ id, value, onChange }: { id?: string; value: string; onChange: (v: string) => void }) => <input id={id} value={value} onChange={(e) => onChange(e.target.value)} />,
}));
const save = vi.hoisted(() => vi.fn());
vi.mock("../accounts/useGapRecords", () => ({
  gapNewId: () => `new-${Math.random()}`,
  useSaveGapRecords: () => ({
    mutateAsync: async (writes: unknown) => {
      save(writes);
      if (device.refuse) throw new Error("refused");
    },
  }),
}));
const toasts = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("react-toastify", () => ({ toast: toasts }));
const celebrate = vi.hoisted(() => vi.fn());
vi.mock("../../shared/feedback/saveFeedback", () => ({ celebrateSave: celebrate }));

const debt = (id: string, amount: number, over: Partial<Debt> = {}): Debt => ({ id, userId: "u", person: "Piraeus", direction: "owed_by_me", label: id, amount, date: new Date(2026, 9, 2), createdAt: new Date(2026, 9, 2), updatedAt: new Date(2026, 9, 2), ...over });
const onClose = vi.fn();
/** Goes away when it closes, as on the page — unless `stays`. */
function Host({ debts, stays }: { debts: Debt[]; stays?: boolean }) {
  const [shown, setShown] = useState(true);
  const close = () => {
    onClose();
    if (!stays) setShown(false);
  };
  return shown ? <PayManyWizard person="Piraeus" debts={payableTogether(debts.map((d) => computeDebtStatus(d, [])))} formatCurrency={(n) => `€${n.toFixed(2)}`} onClose={close} /> : null;
}
const open = (debts: Debt[] = [debt("Rent", 800), debt("Market", 50), debt("Tyres", 420)], stays?: boolean) =>
  render(
    <MemoryRouter>
      <Host debts={debts} stays={stays} />
    </MemoryRouter>,
  );
const dialog = () => screen.getByRole("dialog");
const next = () => userEvent.click(within(dialog()).getByRole("button", { name: /^Next/ }));
const typed = () => within(dialog()).queryByLabelText(/^How much are you giving/);
const give = async (amount: string) => {
  await userEvent.clear(typed()!);
  await userEvent.type(typed()!, amount);
};
/** Alpha, the amount, Next: on «Where it goes». */
const toSplit = async (amount: string) => {
  await userEvent.click(within(dialog()).getByRole("button", { name: /^Alpha/ }));
  await next();
  await give(amount);
  await next();
};
const tiles = () => within(dialog()).getAllByRole("checkbox");
const tile = (name: string) => tiles().find((t) => t.textContent!.startsWith(name))!;
const saved = () => (save.mock.calls[0][0] as GapWrites).payments.map(({ data }) => [data.debtId, data.amount, data.accountId]);

beforeAll(async () => {
  window.matchMedia ??= ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
  await i18n.changeLanguage("en");
});
beforeEach(() => {
  [save, onClose, celebrate, toasts.success, toasts.error].forEach((spy) => spy.mockReset());
  Object.assign(device, { alpha: 5000, refuse: false, accounts: [{ id: "alpha", name: "Alpha Bank", kind: "bank", main: true }, { id: "cash", name: "Cash", kind: "cash" }] });
});

describe("from where, and how much", () => {
  it("names the person and what is owed, starts with nothing chosen, and asks for the card", async () => {
    open();
    expect(dialog()).toHaveTextContent("Payment · Piraeus");
    expect(dialog()).toHaveTextContent("You owe €1270.00 on 3 debts");
    expect(within(dialog()).queryAllByRole("button", { pressed: true })).toHaveLength(0);
    await next();
    expect(screen.getByText("Choose where the money came from: a card or cash.")).toBeInTheDocument();
    expect(typed()).toBeNull();
  });

  it("the amount starts empty, with today beside it; without one, Next says so", async () => {
    open();
    await userEvent.click(screen.getByRole("button", { name: /^Alpha/ }));
    await next();
    expect(typed()).toHaveValue("");
    expect(typed()).toBeValid();
    await next();
    expect(typed()).toBeInvalid();
    expect(screen.queryAllByRole("checkbox")).toHaveLength(0);
  });

  it("more than all of them need is refused where it is typed, to the cent", async () => {
    open();
    await toSplit("1270.01");
    expect(typed()).toBeInvalid();
    expect(dialog()).toHaveTextContent("€0.01 left over. Give less.");
    await give("1270");
    await next();
    expect(tiles()).toHaveLength(3);
  });

  it("a day still to come is said at once, and Next stays there", async () => {
    open();
    await userEvent.click(screen.getByRole("button", { name: /^Alpha/ }));
    await next();
    await give("720");
    const day = within(dialog()).getByLabelText(/^When/);
    await userEvent.clear(day);
    await userEvent.type(day, "2999-01-01");
    expect(screen.getByText(/can't be dated in the future/)).toBeInTheDocument();
    await next();
    expect(typed()).toBeInTheDocument();
  });

  it("more than the card holds is refused there too, and the rail does not go round it", async () => {
    device.alpha = 700;
    open();
    await toSplit("720");
    // 720 − 700.
    expect(dialog()).toHaveTextContent("€20.00");
    await userEvent.click(within(dialog()).getByRole("button", { name: /Check/ }));
    expect(typed()).toBeInTheDocument();
    await give("700");
    await next();
    expect(tiles()).toHaveLength(3);
  });

  it("with no card or cash at all, starts at the amount and saves without naming one", async () => {
    device.accounts = [];
    open();
    await give("60");
    await next();
    await next();
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    // "" is «some account»; absent would be a repayment that moved no money.
    expect(saved()).toEqual([["Market", 50, ""], ["Tyres", 10, ""]]);
  });
});

describe("where it goes", () => {
  it("smallest first, each with what it gets and what is left of it", async () => {
    open();
    await toSplit("720");
    expect(tiles().map((t) => t.textContent)).toEqual(["MarketYou owe €50.00€50.00Paid off", "TyresYou owe €420.00€420.00Paid off", "RentYou owe €800.00€250.00€550.00 left"]);
    expect(tiles().every((t) => t.getAttribute("aria-checked") === "true")).toBe(true);
    expect(dialog()).toHaveTextContent("2 of the 3 debts are paid off. On these you will owe €550.00, down from €1270.00.");
  });

  it("a tap leaves one out and shares the money again; another puts it back", async () => {
    open();
    await toSplit("720");
    await userEvent.click(tile("Tyres"));
    expect(tile("Tyres")).not.toBeChecked();
    // 720 − 50 = 670; 800 − 670 = 130.
    expect(tiles().map((t) => t.textContent)).toEqual(["MarketYou owe €50.00€50.00Paid off", "TyresYou owe €420.00€0.00Left as it is", "RentYou owe €800.00€670.00€130.00 left"]);
    expect(dialog()).toHaveTextContent("1 of the 3 debts is paid off.");
    await userEvent.click(tile("Tyres"));
    expect(tile("Rent")).toHaveTextContent("€250.00");
  });

  it("money left over after leaving one out is not passed on: it says how much", async () => {
    open();
    await toSplit("720");
    await userEvent.click(tile("Rent"));
    expect(screen.getByRole("alert")).toHaveTextContent("€250.00 left over. Give less, or add another debt.");
    await next();
    expect(tiles()).toHaveLength(3);
    await userEvent.click(within(dialog()).getByRole("button", { name: /Check/ }));
    expect(tiles()).toHaveLength(3);
    await userEvent.click(tile("Rent"));
    await next();
    expect(checkText()).toContain("€720.00");
  });

  it("a debt with no name of its own is told apart by its day", async () => {
    open([debt("a", 10, { label: undefined, date: new Date(2026, 9, 3) }), debt("b", 20, { label: undefined, date: new Date(2026, 10, 4) })]);
    await toSplit("15");
    expect(tiles()[0]).toHaveTextContent("3 Oct 2026");
    expect(tiles()[1]).toHaveTextContent("4 Nov 2026");
  });
});

describe("the check, and saving", () => {
  it("lists what each gets, adding up to what leaves the card", async () => {
    open();
    await toSplit("720");
    await next();
    expect(checkRows()[0]).toEqual(["Alpha Bank", i18n.t("debts.paidFrom")]);
    const lines = checkLines(screen.getByRole("group", { name: "Where it goes" }));
    expect(lines).toEqual([["Market", "€50.00Paid off"], ["Tyres", "€420.00Paid off"], ["Rent", "€250.00€550.00 left"], ["Leaves Alpha Bank", "€720.00"]]);
    const figures = lines.map(([, value]) => Number(/^€([\d.]+?\d\d)(?=\D|$)/.exec(value)![1]) * 100);
    expect(figures.slice(0, 3).reduce((a, b) => a + b)).toBe(figures[3]);
    expect(save).not.toHaveBeenCalled();
  });

  it("names the ones left out", async () => {
    open();
    await toSplit("720");
    await userEvent.click(tile("Tyres"));
    await next();
    expect(checkText()).toContain("«Tyres»");
    expect(checkLines(screen.getByRole("group", { name: "Where it goes" })).map(([label]) => label)).toEqual(["Market", "Rent", "Leaves Alpha Bank"]);
  });

  it("saves one repayment per debt, today, closes and says how many were paid off", async () => {
    open();
    await toSplit("720");
    await next();
    await userEvent.dblClick(screen.getByRole("button", { name: "Save" }));
    expect(save).toHaveBeenCalledTimes(1);
    expect(saved()).toEqual([["Market", 50, "alpha"], ["Tyres", 420, "alpha"], ["Rent", 250, "alpha"]]);
    const { payments, debtCash } = save.mock.calls[0][0] as GapWrites;
    expect(payments.every((p) => toISODay(p.data.date) === toISODay(new Date()))).toBe(true);
    expect(debtCash.map((r) => r.amount)).toEqual([50, 420, 250]);
    expect(toasts.success).toHaveBeenCalledWith("Repayment of €720.00 recorded — 2 debts are settled");
    // The debt still on the page lights; two paid off are a milestone.
    expect(celebrate).toHaveBeenCalledWith({ kind: "new", collection: "debts", id: "Rent", milestone: true });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(toasts.error).not.toHaveBeenCalled();
  });

  it("were it pressed again, the same repayments are written, never new ones", async () => {
    open(undefined, true);
    await toSplit("720");
    await next();
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    const ids = save.mock.calls.map(([writes]) => (writes as GapWrites).payments.map((p) => p.id));
    expect(new Set(ids[0]).size).toBe(3);
    expect(ids[1]).toEqual(ids[0]);
  });

  it("closing none is an ordinary repayment's toast, and no milestone", async () => {
    open();
    await toSplit("30");
    expect(dialog()).toHaveTextContent("None is paid off yet. On these you will owe €1240.00, down from €1270.00.");
    await next();
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(saved()).toEqual([["Market", 30, "alpha"]]);
    expect(toasts.success).toHaveBeenCalledWith("Repayment of €30.00 recorded");
    expect(celebrate).toHaveBeenCalledWith(expect.objectContaining({ id: "Market", milestone: false }));
  });

  it("refused by the server: it is said", async () => {
    device.refuse = true;
    open();
    await toSplit("720");
    await next();
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(toasts.error).toHaveBeenCalledWith(i18n.t("debts.saveFailed")));
  });
});
