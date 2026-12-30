import { describe, it, expect, vi, beforeAll } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import userEvent from "@testing-library/user-event";
import i18n from "../../../i18n";
import TransactionViewModal from "./TransactionsViewModal";
import { investmentKeys } from "../../budget/useInvestments";
import type { LockState } from "../hooks/useRecordLocks";
import type { Category, InvestmentGoal, Transaction } from "../../../shared/types/IndexTypes";

// The record's own sheet, which on a phone is where it is changed and deleted.
// A goal's or an investment's mirror is changed and deleted from its goal.

vi.mock("../../../firebase/firestore", () => ({}));
vi.mock("../../../shared/hooks/useCurrencyConverter", () => ({ useCurrencyConverter: () => ({ displayCurrency: "EUR", convert: (n: number) => n }) }));
vi.mock("../../accounts/useMoneyAccounts", () => ({
  useAccountList: () => [
    { id: "eb", name: "Eurobank", kind: "bank", main: true },
    { id: "rev", name: "Revolut", kind: "bank" },
  ],
}));

const today = new Date();
const row = (extra: Partial<Transaction> = {}) =>
  ({ id: "t", userId: "u", amount: 10, type: "expense", categoryId: "food", date: today, description: "Bread", createdAt: today, updatedAt: today, ...extra }) as Transaction;
const format = (n: number) => `€${n.toFixed(2)}`;
/** What the box with this label holds. */
const box = (label: string) => screen.getByText(label, { selector: "dt" }).nextElementSibling!;

beforeAll(async () => {
  await i18n.changeLanguage("en");
});

describe("the record's sheet", () => {
  it("edits and deletes a plain record", async () => {
    const onEdit = vi.fn();
    const onDelete = vi.fn();
    render(<TransactionViewModal transaction={row()} categories={[]} formatCurrency={format} onClose={() => {}} onEdit={onEdit} onDelete={onDelete} />);
    await userEvent.click(screen.getByRole("button", { name: "Delete" }));
    await userEvent.click(screen.getByRole("button", { name: /Edit/ }));
    expect(onDelete).toHaveBeenCalledOnce();
    expect(onEdit).toHaveBeenCalledOnce();
  });

  it("says which card the money came out of or went into — the main one when none was named", () => {
    const { unmount } = render(<TransactionViewModal transaction={row({ accountId: "rev" })} categories={[]} formatCurrency={format} onClose={() => {}} />);
    expect(box("Came out of")).toHaveTextContent("Revolut");
    unmount();
    render(<TransactionViewModal transaction={row({ type: "income" })} categories={[]} formatCurrency={format} onClose={() => {}} />);
    expect(box("Went into")).toHaveTextContent("Eurobank (main)");
  });

  it("a card deleted since is said so: the main one never had this money", () => {
    render(<TransactionViewModal transaction={row({ accountId: "gone" })} categories={[]} formatCurrency={format} onClose={() => {}} />);
    expect(box("Came out of")).toHaveTextContent(/^Deleted card$/);
    expect(screen.queryByText(/Eurobank/)).toBeNull();
  });

  it("shows the time it was recorded — with its day when that was another one", () => {
    const at = new Date(2026, 9, 13, 16, 33);
    const { unmount } = render(<TransactionViewModal transaction={row({ date: new Date(2026, 9, 13), createdAt: at })} categories={[]} formatCurrency={format} onClose={() => {}} />);
    expect(screen.getByText("Recorded").nextSibling).toHaveTextContent("16:33");
    unmount();
    render(<TransactionViewModal transaction={row({ date: new Date(2026, 9, 10), createdAt: at })} categories={[]} formatCurrency={format} onClose={() => {}} />);
    expect(screen.getByText("Recorded").nextSibling).toHaveTextContent(/13 Oct/);
  });

  it("locks both for a goal's mirror", () => {
    render(
      <MemoryRouter>
        <TransactionViewModal
          transaction={row({ type: "investment", isInvestmentTransaction: true, isGoalTransaction: true, contributionType: "deposit", goalId: "g1" })}
          categories={[]}
          formatCurrency={format}
          onClose={() => {}}
          onEdit={() => {}}
          onDelete={() => {}}
        />
      </MemoryRouter>,
    );
    expect(screen.getByRole("link", { name: "Changed only from Goals" })).toHaveAttribute("href", "/goals");
    expect(screen.getByRole("button", { name: "Delete" })).toBeDisabled();
    expect(screen.getByRole("button", { name: /Edit/ })).toBeDisabled();
  });
});

describe("the expense of a goal a friend paid", () => {
  const covered = { lock: { kind: "covered" as const, debtId: "d1", person: "Nikos", payeeLocked: false }, pending: false };

  function DebtsStub() {
    const state = useLocation().state as { person?: string } | null;
    return <p>debts page for {state?.person}</p>;
  }

  it("is edited (payee, notes) but not deleted here, and says where it changes", async () => {
    const onEdit = vi.fn();
    render(
      <MemoryRouter initialEntries={["/transactions"]}>
        <Routes>
          <Route path="/transactions" element={<TransactionViewModal transaction={row({ amount: 550 })} categories={[]} formatCurrency={format} onClose={() => {}} onEdit={onEdit} onDelete={() => {}} lock={covered} />} />
          <Route path="/debts" element={<DebtsStub />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(screen.getByRole("button", { name: "Delete" })).toBeDisabled();
    expect(screen.getByRole("button", { name: /Edit/ })).toBeEnabled();
    expect(screen.getByText(/Nikos/)).toBeInTheDocument();

    // The link opens Debts on the person the debt is with.
    await userEvent.click(screen.getByRole("link", { name: /Debt: Nikos/ }));
    expect(screen.getByText("debts page for Nikos")).toBeInTheDocument();
  });

  it("holds both buttons while it isn't known yet whether a debt owns it", () => {
    render(<TransactionViewModal transaction={row()} categories={[]} formatCurrency={format} onClose={() => {}} onEdit={() => {}} onDelete={() => {}} lock={{ lock: undefined, pending: true }} />);
    expect(screen.getByRole("button", { name: "Delete" })).toBeDisabled();
    expect(screen.getByRole("button", { name: /Edit/ })).toBeDisabled();
    expect(screen.getByText(/Checking whether it belongs to a debt/)).toBeInTheDocument();
  });
});

describe("the expense of a final bill", () => {
  it("adds a box saying it is one, and which months it closed (owner, 2026-11-26)", async () => {
    const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");
    const { billKeys } = await import("../../bills/billCache");
    const client = new QueryClient();
    const at = new Date(2026, 9, 15);
    // 96 € for July – October: the clearing on October, three 0-rows covered by it.
    const payments = [
      { id: "clear", userId: "", billId: "water", periodKey: "2026-10", amount: 96, paidDate: at, transactionId: "t", covers: ["c7", "c8", "c9"], createdAt: at },
      ...["07", "08", "09"].map((m) => ({ id: `c${Number(m)}`, userId: "", billId: "water", periodKey: `2026-${m}`, amount: 0, paidDate: at, coveredBy: "clear", createdAt: at })),
    ];
    client.setQueryData(billKeys.all(""), [{ id: "water", name: "EYDAP", payments }]);
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <TransactionViewModal transaction={row({ billId: "water", amount: 96 })} categories={[]} formatCurrency={format} onClose={() => {}} />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(screen.getByRole("link", { name: /Bill: EYDAP.*Closes 4 months: Jul 2026 – Oct 2026/ })).toHaveAttribute("href", "/bills");
  });

  it("many periods paid at once: how many and which, the scattered ones apart, years as years", async () => {
    const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");
    const { billKeys } = await import("../../bills/billCache");
    const at = new Date(2026, 9, 15);
    const box = (frequency: string, own: string, others: string[]) => {
      const client = new QueryClient();
      const payments = [
        { id: "all", userId: "", billId: "rent", periodKey: own, amount: 96, paidDate: at, transactionId: "t", together: true, covers: others, createdAt: at },
        ...others.map((key) => ({ id: key, userId: "", billId: "rent", periodKey: key, amount: 0, paidDate: at, coveredBy: "all", together: true, createdAt: at })),
      ];
      client.setQueryData(billKeys.all(""), [{ id: "rent", name: "Rent", frequency, createdAt: new Date(2026, 0, 1), payments }]);
      const { unmount } = render(
        <QueryClientProvider client={client}>
          <MemoryRouter>
            <TransactionViewModal transaction={row({ billId: "rent", amount: 96 })} categories={[]} formatCurrency={format} onClose={() => {}} />
          </MemoryRouter>
        </QueryClientProvider>,
      );
      const said = screen.getByRole("link", { name: /Bill: Rent/ }).textContent;
      unmount();
      return said;
    };
    expect(box("monthly", "2027-05", ["2027-01", "2027-02"])).toContain("3 months: Jan 2027 – Feb 2027, May 2027");
    expect(box("yearly", "2028", ["2027"])).toMatch(/2 years: 2027–2028/);
  });

  it("an ordinary payment says its month; a deleted bill has nowhere to go", async () => {
    const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");
    const { billKeys } = await import("../../bills/billCache");
    const client = new QueryClient();
    const at = new Date(2026, 9, 15);
    client.setQueryData(billKeys.all(""), [{ id: "water", name: "EYDAP", payments: [{ id: "p", userId: "", billId: "water", periodKey: "2026-09", amount: 24, paidDate: at, transactionId: "t", createdAt: at }] }]);
    const sheet = (billId: string) => (
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <TransactionViewModal transaction={row({ billId })} categories={[]} formatCurrency={format} onClose={() => {}} />
        </MemoryRouter>
      </QueryClientProvider>
    );
    const { unmount } = render(sheet("water"));
    expect(screen.getByRole("link", { name: /Bill: EYDAP.*For Sep 2026/ })).toBeInTheDocument();
    unmount();
    render(sheet("gone"));
    expect(screen.queryByRole("link")).toBeNull();
  });
});

describe("nothing is said twice (R80)", () => {
  const food = [{ id: "food", name: "Groceries", type: "expense", icon: "🛒" }] as Category[];
  const sheet = (tx: Transaction, records: Transaction[] = []) =>
    render(
      <MemoryRouter>
        <TransactionViewModal transaction={tx} records={records} categories={food} formatCurrency={format} onClose={() => {}} onEdit={() => {}} onDelete={() => {}} />
      </MemoryRouter>,
    );
  const boxes = () => screen.getAllByRole("term").map((d) => d.textContent);

  it("a plain expense: its kind in the title, its name, category and amount once on top, the rest in boxes", () => {
    const day = new Date(2026, 11, 24);
    sheet(row({ date: day, createdAt: day, notes: "Two loaves" }));
    expect(screen.getByRole("heading", { name: "Expense" })).toBeInTheDocument();
    expect(screen.getAllByText(/Bread/)).toHaveLength(1);
    expect(screen.getAllByText(/Groceries/)).toHaveLength(1);
    expect(screen.getAllByText(/€10\.00/)).toHaveLength(1);
    expect(screen.getByText("−€10.00")).toBeInTheDocument();
    expect(boxes()).toEqual(["Date", "Recorded", "Came out of", "Notes"]);
    expect(box("Date")).toHaveTextContent("Thu 24 Dec 2026");
  });

  it("fuel: the fill-up in its own part, and what the station took this year", () => {
    const now = new Date();
    const bp = row({ id: "a", description: "BP", amount: 49.94, date: now, metadata: { fuelType: "petrol", quantity: 28.67, pricePerUnit: 1.742, totalCost: 49.94, odometer: 84210 } });
    sheet(bp, [bp, row({ id: "b", description: "bp", amount: 60.1, date: now })]);
    expect(screen.getByRole("heading", { name: "The fill-up" })).toBeInTheDocument();
    expect(boxes().slice(-4)).toEqual(["Fuel type", "Quantity", "Price / L", "Odometer"]);
    expect(box("Quantity")).toHaveTextContent("28.67 L");
    expect(box("Odometer")).toHaveTextContent("84,210 km");
    // 49.94 + 60.10
    expect(screen.getByText("BP this year").nextElementSibling).toHaveTextContent("2 times, €110.04");
  });

  it("an expense a goal paid: how much was the goal's and how much yours", () => {
    const paid = (fromGoalAmount: number) => row({ description: "Plaisio", amount: 1200, fromGoalId: "g1", fromGoalName: "Laptop", fromGoalAmount });
    const { unmount } = sheet(paid(1000));
    // 1,200 − 1,000 = 200
    expect(screen.getByRole("link", { name: /Goal: Laptop.*It paid €1000\.00, you paid €200\.00/ })).toHaveAttribute("href", "/goals");
    unmount();
    sheet(paid(1200));
    expect(screen.getByRole("link", { name: /Goal: Laptop.*It paid all of it/ })).toBeInTheDocument();
  });

  it("an expense of a goal which paid none of it: tied to it, and changed freely", () => {
    sheet(row({ description: "Taxi", amount: 12, fromGoalId: "g1", fromGoalName: "Laptop", fromGoalAmount: 0 }));
    expect(screen.getByRole("link", { name: /Goal: Laptop.*You paid it, not the goal's money/ })).toHaveAttribute("href", "/goals");
    expect(screen.getByRole("button", { name: /Edit/ })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Delete" })).toBeEnabled();
  });

  it("money freed from a goal has no sign: it is not income", () => {
    sheet(row({ type: "income", amount: 400, description: "Laptop", isGoalTransaction: true, isInvestmentTransaction: true, contributionType: "withdrawal", goalId: "g1" }));
    expect(screen.getByRole("heading", { name: "Withdrawal from a goal" })).toBeInTheDocument();
    expect(screen.getByText("€400.00")).toBeInTheDocument();
  });

  it("a loan's repayment: the interest and the whole beside the part that came off the loan", () => {
    const part = (id: string, amount: number, debtPart: "principal" | "interest") => row({ id, amount, debtPart, debtId: "d", debtPaymentId: "pay", description: "Bank" });
    const principal = part("p", 231.4, "principal");
    sheet(principal, [principal, part("i", 18.6, "interest")]);
    expect(screen.getByRole("heading", { name: "Loan" })).toBeInTheDocument();
    expect(box("Interest")).toHaveTextContent("€18.60");
    expect(box("Whole repayment")).toHaveTextContent("€250.00");
    expect(screen.getByRole("link", { name: /Debt.*Changed only from Debts/ })).toHaveAttribute("href", "/debts");
    expect(screen.getByRole("button", { name: /Edit/ })).toBeDisabled();
  });

  it("a debt's money kept after the debt was deleted is an ordinary record: free to change", () => {
    sheet(row({ debtId: "d", debtPart: "loan", debtKept: true }));
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.getByRole("button", { name: /Edit/ })).toBeEnabled();
  });
});

describe("what the record is tied to", () => {
  const goal = (id: string, extra: Partial<InvestmentGoal>) => ({ id, name: id, goalType: "targeted", isActive: true, isCompleted: false, ...extra }) as InvestmentGoal;
  const GOALS = [goal("trip", {}), goal("fund", { goalType: "open_ended" }), goal("monthly", { targetPeriod: "monthly" })];

  function Arrived() {
    const { pathname, state } = useLocation();
    return <output>{`${pathname} ${JSON.stringify(state)}`}</output>;
  }
  const FOOD = [{ id: "food", name: "Groceries", type: "expense", icon: "🛒" }] as Category[];
  /** The details with the goals on the device, or none come yet. */
  function sheet(tx: Transaction, { goals = GOALS, lock, onClose = () => {} }: { goals?: InvestmentGoal[] | null; lock?: LockState; onClose?: () => void } = {}) {
    const client = new QueryClient();
    if (goals) client.setQueryData(investmentKeys.goals(""), goals);
    return render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={["/transactions"]}>
          <Routes>
            <Route path="/transactions" element={<TransactionViewModal transaction={tx} categories={FOOD} formatCurrency={format} onClose={onClose} onEdit={() => {}} onDelete={() => {}} lock={lock} />} />
            <Route path="*" element={<Arrived />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
  }
  const mirror = (goalId: string, extra: Partial<Transaction> = {}) => row({ type: "investment", isInvestmentTransaction: true, contributionType: "deposit", goalId, description: "x", ...extra });
  const head = () => document.querySelector(".modal-header")!.className;

  it("an investment's money leads to that investment, and closes the details on the way", async () => {
    const onClose = vi.fn();
    sheet(mirror("fund"), { onClose });
    expect(screen.getByRole("heading", { name: "Deposit to an investment" })).toBeInTheDocument();
    expect(head()).toMatch(/tone-head-invest/);
    // The title said it: no category under the name.
    expect(screen.queryByText("Groceries")).toBeNull();
    expect(screen.getByText("−€10.00")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("link", { name: "Changed only from Investments" }));
    expect(onClose).toHaveBeenCalledOnce();
    expect(screen.getByText('/investments {"goal":"fund"}')).toBeInTheDocument();
  });

  it("goes where the goal is listed: set aside every month is on Investments, a trip on Goals", () => {
    const { unmount } = sheet(mirror("monthly"));
    expect(screen.getByRole("link")).toHaveAttribute("href", "/investments");
    unmount();
    sheet(mirror("trip", { isGoalTransaction: true }));
    expect(head()).toMatch(/tone-head-goal/);
    expect(screen.queryByText("Groceries")).toBeNull();
    expect(screen.getByRole("link")).toHaveAttribute("href", "/goals");
  });

  it("with the goals not come yet, an investment's money still leads to Investments", () => {
    sheet(mirror("fund"), { goals: null });
    expect(screen.getByRole("link")).toHaveAttribute("href", "/investments");
  });

  it("money out of an investment comes in, with its sign", () => {
    sheet(mirror("fund", { contributionType: "withdrawal" }));
    expect(screen.getByRole("heading", { name: "Withdrawal from an investment" })).toBeInTheDocument();
    expect(screen.getByText("+€10.00")).toBeInTheDocument();
    expect(box("Went into")).toHaveTextContent("Eurobank (main)");
  });

  it("a goal deleted since: still said, with nowhere to go", () => {
    const { unmount } = sheet(row({ fromGoalId: "gone", fromGoalName: "Laptop", fromGoalAmount: 10 }));
    expect(screen.getByText("Goal: Laptop")).toHaveTextContent("It paid all of it");
    expect(screen.queryByRole("link")).toBeNull();
    unmount();
    sheet(mirror("gone", { isGoalTransaction: true }));
    expect(screen.getByText("Changed only from Goals")).toBeInTheDocument();
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("a goal's money handed to someone: from which card to whom, and back", () => {
    const { unmount } = sheet(mirror("trip", { isGoalTransaction: true, heldBy: "Athanasia", accountId: "rev" }));
    expect(box("Given")).toHaveTextContent("Revolut → Athanasia");
    unmount();
    const back = sheet(mirror("trip", { isGoalTransaction: true, heldBy: "Athanasia", accountId: "rev", contributionType: "withdrawal" }));
    expect(box("Given back")).toHaveTextContent("Athanasia → Revolut");
    back.unmount();
    // Kept by nobody else, it never left the card.
    sheet(mirror("trip", { isGoalTransaction: true, accountId: "rev" }));
    expect(box("Kept in")).toHaveTextContent("Revolut");
  });

  it.each([
    [false, "Paid for you. The amount, day and card change from the debt, and it is deleted with it."],
    // The debt finds it only by its figures, so the payee is the debt's too.
    [true, "Paid for you. Everything but the notes changes from the debt, and it is deleted with it."],
  ])("what a friend paid (payee locked: %s) says what is still yours to change", (payeeLocked, words) => {
    sheet(row({ amount: 550 }), { lock: { lock: { kind: "covered", debtId: "d1", person: "Nikos", payeeLocked }, pending: false } });
    expect(screen.getByRole("link", { name: /^Debt: Nikos/ })).toHaveAttribute("href", "/debts");
    expect(screen.getByText(words)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Edit/ })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Delete" })).toBeDisabled();
  });

  it("a day's closing leads to Business and is not changed here", () => {
    sheet(row({ businessEntryId: "e1", description: "Loss · Pharmacy" }));
    expect(screen.getByRole("link", { name: /Business.*Changed and deleted on Business/ })).toHaveAttribute("href", "/business");
    expect(screen.getByRole("button", { name: /Edit/ })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Delete" })).toBeDisabled();
  });

  it("a loan's own money: neither in nor out, no category, and whose debt it is — read off the debts on the device", () => {
    const client = new QueryClient();
    client.setQueryData(["debts", ""], [{ id: "d1", person: "Maria" }]);
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <TransactionViewModal transaction={row({ type: "income", debtId: "d1", debtPart: "loan", description: "Cash" })} categories={FOOD} formatCurrency={format} onClose={() => {}} />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(screen.getByRole("heading", { name: "Loan" })).toBeInTheDocument();
    expect(head()).not.toMatch(/tone-head/);
    expect(screen.queryByText("Groceries")).toBeNull();
    expect(screen.getByRole("link", { name: /^Debt: Maria/ })).toHaveAttribute("href", "/debts");
  });

  it("a transfer, from either half: neither in nor out, and from which card to which", () => {
    const pair = { description: "ATM", transferId: "x", categoryId: "__transfer__" };
    const out = row({ ...pair, id: "out", transferPart: "out", accountId: "rev" });
    const inn = row({ ...pair, id: "in", type: "income", transferPart: "in", accountId: "eb" });
    for (const half of [out, inn]) {
      const { unmount } = render(
        <MemoryRouter>
          <TransactionViewModal transaction={half} records={[out, inn]} categories={FOOD} formatCurrency={format} onClose={() => {}} />
        </MemoryRouter>,
      );
      expect(screen.getByRole("heading", { name: "Transfer" })).toBeInTheDocument();
      expect(head()).not.toMatch(/tone-head/);
      expect(box("From")).toHaveTextContent("Revolut");
      expect(box("To")).toHaveTextContent("Eurobank");
      expect(screen.queryByText(/Came out of|Went into/)).toBeNull();
      unmount();
    }
  });

  it("a transfer whose other half is lost says the card it has", () => {
    sheet(row({ transferId: "x", transferPart: "out", accountId: "rev" }));
    expect(box("Came out of")).toHaveTextContent("Revolut");
  });

  it("a plain record is tied to nothing", () => {
    sheet(row());
    expect(screen.queryByRole("link")).toBeNull();
    expect(head()).toMatch(/tone-head-expense/);
  });
});

describe("its figures, to the cent", () => {
  const sheet = (tx: Transaction, records: Transaction[] = [], money = format) =>
    render(
      <MemoryRouter>
        <TransactionViewModal transaction={tx} records={records} categories={[]} formatCurrency={money} onClose={() => {}} />
      </MemoryRouter>,
    );
  /** The figure as it is handed over, so a stray 0.30000000000000004 shows. */
  const raw = (n: number) => `€${n}`;

  it("the interest's own record: an expense, with what came off the loan and the whole beside it", () => {
    const part = (id: string, amount: number, debtPart: "principal" | "interest") => row({ id, amount, debtPart, debtId: "d", debtPaymentId: "pay", description: "Bank" });
    const interest = part("i", 20.2, "interest");
    sheet(interest, [part("p", 10.1, "principal"), interest], raw);
    expect(screen.getByRole("heading", { name: "Expense" })).toBeInTheDocument();
    // The day, when it was written, the repayment's parts, the card.
    expect(screen.getAllByRole("term").map((d) => d.textContent)).toEqual(["Date", "Recorded", "Off the loan", "Whole repayment", "Came out of"]);
    expect(box("Off the loan")).toHaveTextContent(/^€10\.1$/);
    // 10.10 + 20.20 = 30.30
    expect(box("Whole repayment")).toHaveTextContent(/^€30\.3$/);
  });

  it("what a goal left to you: the amount less what it paid", () => {
    sheet(row({ amount: 49.94, fromGoalId: "g", fromGoalName: "Car", fromGoalAmount: 30.1 }), [], raw);
    // 49.94 − 30.10 = 19.84
    expect(screen.getByText("It paid €30.1, you paid €19.84")).toBeInTheDocument();
  });

  it("the foot is the record's own year, and is absent for the only one of its name", () => {
    const old = (id: string, amount: number) => row({ id, amount, description: "BP", date: new Date(2020, 5, 1) });
    const { unmount } = sheet(old("a", 10.1), [old("a", 10.1), old("b", 20.2), row({ id: "c", amount: 99, description: "BP" })], raw);
    // 10.10 + 20.20 = 30.30; this year's 99 is not 2020's.
    expect(screen.getByText("BP in 2020").nextElementSibling).toHaveTextContent(/^2 times, €30\.3$/);
    unmount();
    sheet(old("a", 10.1), [old("a", 10.1), row({ id: "c", amount: 99, description: "BP" })]);
    expect(screen.queryByText(/BP in 2020/)).toBeNull();
  });
});

describe("what a goal's money made", () => {
  it("a repayment and another goal's deposit say which goal; an ordinary one says nothing", () => {
    const from = { fromGoalId: "g", fromGoalName: "Trip", fromGoalAmount: 10 };
    const show = (extra: Partial<Transaction>) =>
      render(
        <MemoryRouter>
          <TransactionViewModal transaction={row(extra)} categories={[]} formatCurrency={format} onClose={() => {}} />
        </MemoryRouter>,
      );
    const debt = { debtId: "d", debtPaymentId: "p", debtPart: "principal" as const };
    const deposit = { type: "investment" as const, isInvestmentTransaction: true, isGoalTransaction: true, contributionType: "deposit" as const, goalId: "g2" };
    for (const kind of [debt, deposit]) {
      const { unmount } = show({ ...kind, ...from });
      expect(box("From the goal")).toHaveTextContent(/^Trip$/);
      unmount();
      show(kind).unmount();
    }
    show(debt);
    expect(screen.queryByText("From the goal", { selector: "dt" })).toBeNull();
  });
});
