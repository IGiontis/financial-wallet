import { MemoryRouter } from "react-router-dom";
import { describe, it, expect, vi, beforeAll, beforeEach, afterAll } from "vitest";
import { act, render, screen, within, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import i18n from "../../i18n";
import { checkChanges, checkRows, checkText } from "../../test/formCheck";
import type { Category, Transaction } from "../../shared/types/IndexTypes";
import type { Income } from "./incomesUtils";
import IncomesPage from "./IncomesPage";
import { draftToIncome, incomeToDraft } from "./incomeForm";

// Whole pages, many clicks each: alone they take a second or two, but under a
// full parallel run the 5 s default was missed now and then. Room, not a fix
// for slowness — a test that genuinely hangs still fails.
vi.setConfig({ testTimeout: 20_000 });

// The page against the real hooks, with only Firestore and the signed-in user
// stood in for. What these pin down is what leaves the page: the transaction
// «Ήρθε» writes, and the words it keeps — because that is what every other
// screen will read back.

const NOW = new Date(2026, 8, 30, 10, 0); // Wednesday 30 September 2026

const api = vi.hoisted(() => ({
  user: { workspace: {} as Record<string, unknown>, baseCurrency: "EUR", currency: "EUR" },
  transactions: [] as unknown[],
  categories: [] as unknown[],
  createTransaction: vi.fn(),
  deleteTransaction: vi.fn(),
  saveWorkspaceValue: vi.fn(),
  ids: 0,
}));

vi.mock("../../firebase/firestore", () => ({
  getUser: () => Promise.resolve(api.user),
  saveWorkspaceValue: (...args: unknown[]) => {
    api.saveWorkspaceValue(...args);
    return Promise.resolve();
  },
  getTransactions: () => Promise.resolve(api.transactions),
  getCategories: () => Promise.resolve(api.categories),
  createTransaction: (...args: unknown[]) => {
    api.createTransaction(...args);
    return Promise.resolve(args[2]);
  },
  newDocId: () => `new-${++api.ids}`,
  deleteTransaction: (...args: unknown[]) => {
    api.deleteTransaction(...args);
    return Promise.resolve();
  },
  updateTransaction: () => Promise.resolve(),
  createCategories: () => Promise.resolve({}),
}));
vi.mock("../../shared/hooks/useAuth", () => ({ useAuth: () => ({ currentUser: { uid: "u1" } }) }));

const d = (m: number, day: number) => new Date(2026, m - 1, day);
let seq = 0;
const tx = (amount: number, date: Date, extra: Partial<Transaction> = {}) =>
  ({ id: `t${++seq}`, userId: "u1", amount, type: "income", categoryId: "c-other", date, description: "", createdAt: date, updatedAt: date, ...extra }) as Transaction;

const incomes: Income[] = [
  { id: "sal", name: "Μισθός", kind: "salary", amount: 1450, frequency: "monthly", day: 30, start: "2025-09", isSalary: true, categoryId: "c-salary", accountId: "eurobank" },
  { id: "rent", name: "Ενοίκιο που εισπράττω", kind: "rent", amount: 400, frequency: "monthly", day: 5, start: "2025-09", accountId: "revolut" },
  { id: "allow", name: "Επίδομα", kind: "allowance", amount: 70, frequency: "monthly", day: 20, start: "2025-09" },
  { id: "tut", name: "Ιδιαίτερα μαθήματα", kind: "work", amount: 300, variable: true, frequency: "monthly", day: 28, start: "2025-09", pause: { from: "2026-07", to: "2026-08", yearly: true }, categoryId: "c-free", accountId: "cash" },
];
const salaryRecord = tx(1450, d(9, 25), { incomeId: "sal", incomeDue: "2026-09-30", categoryId: "c-salary" });
const others = [
  tx(400, d(9, 5), { incomeId: "rent", incomeDue: "2026-09-05" }),
  tx(70, d(9, 21), { incomeId: "allow", incomeDue: "2026-09-20" }),
  tx(320, d(4, 28), { incomeId: "tut", incomeDue: "2026-04-28", categoryId: "c-free" }),
  tx(340, d(5, 28), { incomeId: "tut", incomeDue: "2026-05-28", categoryId: "c-free" }),
  tx(300, d(6, 29), { incomeId: "tut", incomeDue: "2026-06-28", categoryId: "c-free" }),
];
const accounts = [
  { id: "eurobank", name: "Eurobank", kind: "bank", main: true },
  { id: "revolut", name: "Revolut", kind: "bank" },
  { id: "cash", name: "Μετρητά", kind: "cash" },
];
const categories = [
  { id: "c-salary", name: "Salary", type: "income" },
  { id: "c-free", name: "Freelance", type: "income" },
  { id: "c-other", name: "Other Income", type: "income" },
] as Category[];

function renderPage(view?: "overview") {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <IncomesPage view={view} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

/** The amount the page prints, Greek style, whatever space Intl puts before the €. */
const money = (text: string) => new RegExp(`^${text.replace(".", "\\.")}\\s?€$`);

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  window.matchMedia = ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false })) as unknown as typeof window.matchMedia;
  await i18n.changeLanguage("el");
});

afterAll(() => {
  vi.useRealTimers();
});

beforeEach(() => {
  localStorage.clear();
  api.createTransaction.mockClear();
  api.deleteTransaction.mockClear();
  api.saveWorkspaceValue.mockClear();
  api.categories = categories;
  api.transactions = [salaryRecord, ...others];
  api.user = { workspace: { incomes, "money-accounts": accounts }, baseCurrency: "EUR", currency: "EUR" };
});

describe("the Incomes page", () => {
  it("shows September as the design has it: 1.920 of ≈2.240, the lessons late", async () => {
    renderPage();
    const card = await screen.findByRole("region", { name: /Σεπτέμβριος · ήρθαν/ });
    expect(within(card).getByText(money("1.920,00"))).toBeInTheDocument();
    expect(within(card).getByText(/από ≈2\.240,00/)).toBeInTheDocument();
    expect(within(card).getByText(/λείπουν ≈320,00/)).toBeInTheDocument();

    const waiting = screen.getByRole("region", { name: "Περιμένεις" });
    expect(within(waiting).getByText("Ιδιαίτερα μαθήματα")).toBeInTheDocument();
    expect(within(waiting).getByText("αργεί 2 μέρες")).toBeInTheDocument();
    const arrived = screen.getByRole("region", { name: "Ήρθαν" });
    expect(within(arrived).getByText("✓ 25 Σεπ 2026 · 5 μέρες νωρίς")).toBeInTheDocument();
  });

  it("says which card each income lands on, already arrived or still waiting", async () => {
    renderPage();
    // These two have arrived; the chip used to show only on the ones waiting.
    const arrived = await screen.findByRole("region", { name: "Ήρθαν" });
    expect(within(arrived).getByText("Eurobank")).toBeInTheDocument();
    expect(within(arrived).getByText("Revolut")).toBeInTheDocument();
    const waiting = screen.getByRole("region", { name: "Περιμένεις" });
    expect(within(waiting).getByText("Μετρητά")).toBeInTheDocument();
  });

  it("writes «Ήρθε» as an income transaction tied to the lessons of 28 September", async () => {
    renderPage();
    await userEvent.click(await screen.findByRole("button", { name: "Ήρθε: Ιδιαίτερα μαθήματα" }));

    const sheet = await screen.findByRole("dialog");
    const amount = within(sheet).getByLabelText(/Πόσα ήρθαν/);
    // The mean of the last three, (320 + 340 + 300) / 3.
    expect(amount).toHaveValue("320");
    expect(within(sheet).getByRole("radio", { name: /Μετρητά/ })).toHaveAttribute("aria-checked", "true");
    expect(within(sheet).getByRole("radio", { name: "Σεπ" })).toHaveAttribute("aria-checked", "true");

    await userEvent.clear(amount);
    await userEvent.type(amount, "330");
    // The fields, then the check: nothing is written before it.
    await userEvent.click(within(sheet).getByRole("button", { name: /Επόμενο/ }));
    expect(api.createTransaction).not.toHaveBeenCalled();
    await userEvent.click(within(sheet).getByRole("button", { name: /Καταχώριση/ }));

    expect(api.createTransaction).toHaveBeenCalledTimes(1);
    const [userId, data] = api.createTransaction.mock.calls[0];
    expect(userId).toBe("u1");
    expect(data).toEqual({
      amount: 330,
      type: "income",
      categoryId: "c-free",
      date: new Date(2026, 8, 30),
      description: "Ιδιαίτερα μαθήματα",
      incomeId: "tut",
      incomeDue: "2026-09-28",
      accountId: "cash",
    });

    // On screen at once: the month is complete, at the amount that came.
    const card = screen.getByRole("region", { name: /Σεπτέμβριος · ήρθαν/ });
    await waitFor(() => expect(within(card).getByText(money("2.250,00"))).toBeInTheDocument());
    expect(within(card).getByText("ήρθαν όλα")).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Περιμένεις" })).not.toBeInTheDocument();
  });

  it("asks about the bank when the salary is unrecorded but a reading may hold it, and «Ναι» dates it on the reading", async () => {
    api.transactions = others;
    api.user.workspace["balance-check-ins"] = [{ id: "r1", at: new Date(2026, 8, 28, 20, 0).toISOString(), amounts: { eurobank: 3000 } }];
    renderPage();

    const question = await screen.findByRole("group", { name: "Μισθός: ήταν ήδη στην τράπεζα;" });
    await userEvent.click(within(question).getByRole("button", { name: "Ναι, ήταν μέσα" }));
    const sheet = await screen.findByRole("dialog");
    expect(within(sheet).getByText(/Μπαίνει πριν από την ενημέρωση/)).toBeInTheDocument();
    // The fields, then the check: nothing is written before it.
    await userEvent.click(within(sheet).getByRole("button", { name: /Επόμενο/ }));
    expect(api.createTransaction).not.toHaveBeenCalled();
    await userEvent.click(within(sheet).getByRole("button", { name: /Καταχώριση/ }));

    const [, data] = api.createTransaction.mock.calls[0];
    // No later than the reading's day — and on that day, so marked as inside it.
    expect(data).toMatchObject({ amount: 1450, date: new Date(2026, 8, 28), incomeId: "sal", incomeDue: "2026-09-30", accountId: "eurobank", inReading: true, categoryId: "c-salary" });
  });

  it("keeps «Όχι ακόμα» as the Planner's «περίμενε», and stops asking", async () => {
    api.transactions = others;
    api.user.workspace["balance-check-ins"] = [{ id: "r1", at: new Date(2026, 8, 28, 20, 0).toISOString(), amounts: { eurobank: 3000 } }];
    renderPage();

    const question = await screen.findByRole("group", { name: "Μισθός: ήταν ήδη στην τράπεζα;" });
    await userEvent.click(within(question).getByRole("button", { name: "Όχι ακόμα" }));

    expect(screen.queryByRole("group", { name: "Μισθός: ήταν ήδη στην τράπεζα;" })).not.toBeInTheDocument();
    // Due today, so «Ήρθε» is offered on it instead.
    expect(screen.getByRole("button", { name: "Ήρθε: Μισθός" })).toBeInTheDocument();
    await waitFor(() => expect(api.saveWorkspaceValue).toHaveBeenCalledWith("u1", "planner-occurrences", { "income:sal:2026-09-30": { state: "waiting" } }), { timeout: 2000 });
    expect(api.createTransaction).not.toHaveBeenCalled();
  });
});

// R67: the page reads the app's one day (`useToday`, through `useIncomes`).
// Left open overnight it counted from the day it was opened; now the lessons,
// due the 28th, are a day later the next morning.
describe("the page left open overnight", () => {
  it("counts the late lessons from the new day", async () => {
    vi.setSystemTime(new Date(2026, 8, 29, 22)); // 29 September, late evening
    try {
      renderPage();
      const waiting = await screen.findByRole("region", { name: "Περιμένεις" });
      expect(within(waiting).getByText("αργεί 1 μέρα")).toBeInTheDocument();
      act(() => {
        vi.setSystemTime(new Date(2026, 8, 30, 8)); // 30 September, the next morning
        document.dispatchEvent(new Event("visibilitychange"));
      });
      // 28 → 30 September: two days.
      expect(within(screen.getByRole("region", { name: "Περιμένεις" })).getByText("αργεί 2 μέρες")).toBeInTheDocument();
    } finally {
      vi.setSystemTime(NOW);
    }
  });
});

describe("«Σύνοψη» (R57)", () => {
  it("says what has not come yet, and the late one on a line that opens it", async () => {
    renderPage("overview");
    const card = await screen.findByRole("region", { name: "Περιμένεις ακόμα" });
    // Came: 1.450 + 400 + 70 = 1.920. Not yet: the lessons, at their mean (320 + 340 + 300) / 3 = 320.
    expect(within(card).getByText(/^≈ 320,00\s?€$/, { selector: "[class*=figure]" })).toBeInTheDocument();
    expect(within(card).getByText(/^από ≈ 2\.240,00\s?€$/)).toBeInTheDocument();
    expect(within(card).getByRole("progressbar")).toHaveAttribute("aria-valuenow", String(Math.round((1920 / 2240) * 100)));
    const line = within(card).getByRole("button", { name: /Αργεί: Ιδιαίτερα μαθήματα/ });
    await userEvent.click(line);
    expect(await screen.findByRole("dialog")).toHaveTextContent("Ιδιαίτερα μαθήματα");
  });

  it("next month, the usual month and the year add up, and a column opens its month", async () => {
    renderPage("overview");
    const ahead = await screen.findByRole("region", { name: "Οι επόμενοι 12 μήνες" });
    // By hand: 1.920 a month for twelve, and the lessons' 320 in ten of them (July and August off).
    const year = 12 * 1920 + 10 * 320;
    const read = (text: string) => Number(text.replace(/[^\d,]/g, "").replace(",", "."));
    expect(year).toBe(26240);
    expect(within(ahead).getByText(/^≈ 26\.240,00\s?€$/)).toBeInTheDocument();
    expect(read(screen.getByText("Μέσος μήνας").nextElementSibling!.textContent!)).toBeCloseTo(year / 12, 2);
    expect(screen.getByRole("button", { name: /^Οκτώβριος ≈ 2\.240,00/ })).toBeInTheDocument();
    const columns = within(ahead).getAllByRole("button");
    expect(columns.reduce((sum, c) => sum + read(c.getAttribute("aria-label")!), 0)).toBeCloseTo(year, 2);
    await userEvent.click(columns[10]); // July 2027: no lessons
    expect(columns[10]).toHaveAccessibleName(/^Ιούλιος — 1\.920,00/);
    expect(await screen.findByRole("dialog")).toHaveTextContent("1.920,00");
  });

  it("says when all of the month has come", async () => {
    api.transactions = [salaryRecord, ...others, tx(330, d(9, 28), { incomeId: "tut", incomeDue: "2026-09-28" })];
    renderPage("overview");
    const card = await screen.findByRole("region", { name: "Ήρθαν όλα του μήνα" });
    expect(within(card).getByText(money("2.250,00"))).toBeInTheDocument(); // 1.920 + 330, what really came
    expect(within(card).getByRole("progressbar")).toHaveAttribute("aria-valuenow", "100");
  });
});

describe("what cannot be taken back asks first", () => {
  it("deletes an income from its ⋮ only after a yes, and «Ακύρωση» keeps it", async () => {
    renderPage();
    const openMenu = async () => userEvent.click(await screen.findByRole("button", { name: "Επίδομα: ενέργειες" }));

    await openMenu();
    await userEvent.click(screen.getByRole("menuitem", { name: "Διαγραφή" }));
    let sheet = await screen.findByRole("dialog");
    expect(within(sheet).getByText("Σίγουρα θες να διαγράψεις το «Επίδομα»;")).toBeInTheDocument();
    await userEvent.click(within(sheet).getByRole("button", { name: "Ακύρωση" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Επίδομα: λεπτομέρειες" })).toBeInTheDocument();

    await openMenu();
    await userEvent.click(screen.getByRole("menuitem", { name: "Διαγραφή" }));
    sheet = await screen.findByRole("dialog");
    await userEvent.click(within(sheet).getByRole("button", { name: "Διαγραφή" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Επίδομα: λεπτομέρειες" })).not.toBeInTheDocument());
    await waitFor(
      () =>
        expect(api.saveWorkspaceValue).toHaveBeenCalledWith(
          "u1",
          "incomes",
          incomes.filter((i) => i.id !== "allow"),
        ),
      { timeout: 2000 },
    );
  });

  it("undoes an «Ήρθε» from the row's ⋮ — deleting its transaction — only after a yes", async () => {
    renderPage();
    const undo = async () => {
      await userEvent.click(await screen.findByRole("button", { name: "Μισθός: ενέργειες" }));
      await userEvent.click(screen.getByRole("menuitem", { name: "Αναίρεση «Ήρθε»" }));
      return screen.getByRole("dialog");
    };

    let sheet = await undo();
    expect(within(sheet).getByRole("heading", { name: "Αναίρεση του «Ήρθε»" })).toBeInTheDocument();
    // Which one goes is named: 1.450 of Friday 25 September.
    expect(within(sheet).getByText(/Θα σβηστεί η συναλλαγή των 1\.450,00\s?€ της .*25 Σεπ 2026/)).toBeInTheDocument();
    await userEvent.click(within(sheet).getByRole("button", { name: "Ακύρωση" }));
    expect(api.deleteTransaction).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    sheet = await undo();
    await userEvent.click(within(sheet).getByRole("button", { name: "Αναίρεση" }));
    await waitFor(() => expect(api.deleteTransaction).toHaveBeenCalledTimes(1));
    expect(api.deleteTransaction.mock.calls[0][1]).toBe(salaryRecord.id);
  });

  it("undoes an «ήρθε» said with no transaction — the word is taken back, nothing is deleted", async () => {
    // September's allowance marked as come from the Planner: a word, no record.
    api.transactions = [salaryRecord, ...others.filter((t) => t.incomeId !== "allow")];
    api.user.workspace["planner-occurrences"] = { "income:allow:2026-09-20": { state: "received", date: "2026-09-21" } };
    renderPage();

    await userEvent.click(await screen.findByRole("button", { name: "Επίδομα: ενέργειες" }));
    await userEvent.click(screen.getByRole("menuitem", { name: "Αναίρεση «Ήρθε»" }));
    const sheet = screen.getByRole("dialog");
    expect(within(sheet).getByText(/θα ξαναφαίνεται ότι το περιμένεις. Δεν γράφτηκε συναλλαγή/)).toBeInTheDocument();
    await userEvent.click(within(sheet).getByRole("button", { name: "Αναίρεση" }));

    await waitFor(() => expect(api.saveWorkspaceValue).toHaveBeenCalledWith("u1", "planner-occurrences", {}), { timeout: 2000 });
    expect(api.deleteTransaction).not.toHaveBeenCalled();
  });

  it("undoes one «Ήρθε» from the card's list, the one tapped, and goes back to the card if not", async () => {
    renderPage();
    await userEvent.click(await screen.findByRole("button", { name: "Ιδιαίτερα μαθήματα: λεπτομέρειες" }));
    // The May one, not the latest.
    await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: /Αναίρεση «Ήρθε» της .*28 Μαΐ 2026/ }));
    let sheet = screen.getByRole("dialog");
    await userEvent.click(within(sheet).getByRole("button", { name: "Ακύρωση" }));
    // Back on the card it was asked from.
    expect(await screen.findByRole("button", { name: /Αναίρεση «Ήρθε» της .*28 Μαΐ 2026/ })).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: /Αναίρεση «Ήρθε» της .*28 Μαΐ 2026/ }));
    sheet = screen.getByRole("dialog");
    await userEvent.click(within(sheet).getByRole("button", { name: "Αναίρεση" }));
    await waitFor(() => expect(api.deleteTransaction).toHaveBeenCalledTimes(1));
    const may = others.find((t) => t.incomeDue === "2026-05-28")!;
    expect(api.deleteTransaction.mock.calls[0][1]).toBe(may.id);
  });
});

describe("an income's card", () => {
  it("comes back when its form or «Ήρθε» is cancelled, and closes to the page", async () => {
    renderPage();
    await userEvent.click(await screen.findByRole("button", { name: "Ιδιαίτερα μαθήματα: λεπτομέρειες" }));
    for (const ask of [/^Επεξεργασία/, "Ήρθε"]) {
      await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: ask }));
      await waitFor(() => expect(screen.queryByText("Κάθε πότε", { selector: "[role=dialog] *" })).toBeNull());
      await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Close" }));
      expect(await screen.findByText("Πού μπαίνουν")).toBeInTheDocument();
    }
    await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("is for reading — how often, how much, where — then edit and delete as rows, and «Ήρθε» alone in the foot", async () => {
    renderPage();
    await userEvent.click(await screen.findByRole("button", { name: "Ιδιαίτερα μαθήματα: λεπτομέρειες" }));
    const card = screen.getByRole("dialog");

    expect(within(card).getByText("Κάθε πότε").nextElementSibling).toHaveTextContent("κάθε μήνα στις 28");
    // A variable income: its mean, and the sum it comes from.
    expect(within(card).getByText("Πόσο").nextElementSibling).toHaveTextContent(/≈ 320,00\s?€/);
    expect(within(card).getByText("Πού μπαίνουν").nextElementSibling).toHaveTextContent("Μετρητά");

    // The rest of the body's buttons are each «Ήρθε»'s undo, one per record.
    const buttons = within(card)
      .getAllByRole("button")
      .map((b) => b.textContent?.trim() || b.getAttribute("aria-label"));
    expect(buttons.filter((b) => !b?.startsWith("Αναίρεση"))).toEqual(["Close", "ΕπεξεργασίαΠοσό, μέρα, κάρτα", "Διαγραφή", "Ήρθε"]);
    expect(buttons.filter((b) => b?.startsWith("Αναίρεση"))).toHaveLength(3);
  });
});

describe("«Αυτή τη φορά…»", () => {
  it("says «δεν θα έρθει» for one time only, from the row's ⋮, into the Planner's store", async () => {
    renderPage();
    await userEvent.click(await screen.findByRole("button", { name: "Ιδιαίτερα μαθήματα: ενέργειες" }));
    await userEvent.click(screen.getByRole("menuitem", { name: "Αυτή τη φορά…" }));
    const sheet = screen.getByRole("dialog");
    expect(within(sheet).getByText(/28 Σεπ 2026/)).toBeInTheDocument();
    await userEvent.click(within(sheet).getByRole("button", { name: /Δεν θα έρθει αυτή τη φορά/ }));

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await waitFor(() => expect(api.saveWorkspaceValue).toHaveBeenCalledWith("u1", "planner-occurrences", { "income:tut:2026-09-28": { state: "skipped" } }), { timeout: 2000 });
  });
});

describe("the form", () => {
  it("walks the numbered steps back and forth, and a change can jump straight to any of them", async () => {
    renderPage();
    await userEvent.click(await screen.findByRole("button", { name: "Επίδομα: ενέργειες" }));
    await userEvent.click(screen.getByRole("menuitem", { name: "Επεξεργασία" }));
    const form = screen.getByRole("dialog");

    const step = (n: number) => within(form).getByRole("button", { name: new RegExp(`^${n}`) });
    expect(step(1)).toHaveAttribute("aria-current", "step");
    // A change: every step is filled in, so the third is a tap away.
    await userEvent.click(step(3));
    expect(step(3)).toHaveAttribute("aria-current", "step");
    await userEvent.click(within(form).getByRole("button", { name: "‹ Πίσω" }));
    expect(step(2)).toHaveAttribute("aria-current", "step");
  });

  it("saves only from the fifth step, the check, which says every answer back", async () => {
    renderPage();
    await userEvent.click(await screen.findByRole("button", { name: "Επίδομα: ενέργειες" }));
    await userEvent.click(screen.getByRole("menuitem", { name: "Επεξεργασία" }));
    const form = screen.getByRole("dialog");

    // One way forward at a time: no Save beside Next.
    expect(within(form).queryByRole("button", { name: "Αποθήκευση" })).toBeNull();
    await userEvent.click(within(form).getByRole("button", { name: /^5/ }));
    expect(checkText()).toMatch(/Επίδομα70,00 €κάθε μήνα στις 20/);
    expect(checkRows()[0][0]).toBe("Κάθε μήνα στις 20");
    expect(checkText()).toContain("Το ίδιο ποσό κάθε φορά");
    expect(checkText()).toMatch(/Χωρίς .*μισθού/);
    expect(within(form).queryByRole("button", { name: /Επόμενο/ })).toBeNull();
    // «No change, no Save»: opened and read back, nothing to save yet.
    expect(within(form).getByRole("button", { name: "Αποθήκευση" })).toBeDisabled();
    expect(within(form).getByText("Δεν άλλαξε τίποτα")).toBeInTheDocument();

    await userEvent.click(within(form).getByRole("button", { name: /^2/ }));
    const amount = within(form).getByLabelText(/Ποσό/) as HTMLInputElement;
    await userEvent.clear(amount);
    await userEvent.type(amount, "75");
    await userEvent.click(within(form).getByRole("button", { name: /^5/ }));
    expect(checkChanges()).toEqual([["Ποσό", "70,00 €", "75,00 €"]]);
    await userEvent.click(within(form).getByRole("button", { name: "Αποθήκευση" }));
    await waitFor(() => expect(api.saveWorkspaceValue).toHaveBeenCalledWith("u1", "incomes", expect.arrayContaining([expect.objectContaining({ id: "allow", amount: 75, day: 20 })])), { timeout: 2000 });
  });

  it("asks yes / no in tiles, no switches: «Ναι» on a break shows its months in the step, «Όχι» hides them, and «Ναι» on salary is saved", async () => {
    renderPage();
    await userEvent.click(await screen.findByRole("button", { name: "Επίδομα: ενέργειες" }));
    await userEvent.click(screen.getByRole("menuitem", { name: "Επεξεργασία" }));
    const form = screen.getByRole("dialog");
    const tile = (question: RegExp, yes: boolean) => within(within(form).getByRole("radiogroup", { name: question })).getByRole("radio", { name: yes ? /^Ναι/ : /^Όχι/ });
    expect(within(form).queryByRole("switch")).toBeNull();
    await userEvent.click(within(form).getByRole("button", { name: /^2/ }));
    expect(tile(/Αλλάζει το ποσό/, false)).toBeChecked();

    await userEvent.click(within(form).getByRole("button", { name: /^4/ }));
    expect(within(form).queryByRole("switch")).toBeNull();
    expect(within(form).queryByText("Από")).toBeNull();
    await userEvent.click(tile(/Κάνει παύση/, true));
    expect(within(form).getByText("Από")).toBeInTheDocument();
    await userEvent.click(tile(/Κάνει παύση/, false));
    expect(within(form).queryByText("Από")).toBeNull();

    await userEvent.click(tile(/μισθός σου/, true));
    await userEvent.click(within(form).getByRole("button", { name: /^5/ }));
    expect(checkChanges()).toEqual([["Ο μισθός μου", "Όχι", "Ναι"]]);
  });

  it("writes exactly what the one-page form wrote: an edit saves the income field by field, only the changed field moved", async () => {
    renderPage();
    await userEvent.click(await screen.findByRole("button", { name: "Επίδομα: ενέργειες" }));
    await userEvent.click(screen.getByRole("menuitem", { name: "Επεξεργασία" }));
    const form = screen.getByRole("dialog");
    // An unchanged edit is not offered at all («No change, no Save»), and writes nothing.
    await userEvent.click(within(form).getByRole("button", { name: /^5/ }));
    expect(within(form).getByRole("button", { name: "Αποθήκευση" })).toBeDisabled();
    // The name with a stray space at its end: still no change.
    await userEvent.click(within(form).getByRole("button", { name: /^1/ }));
    const name = within(form).getByLabelText(/Όνομα/) as HTMLInputElement;
    await userEvent.type(name, " ");
    await userEvent.click(within(form).getByRole("button", { name: /^5/ }));
    expect(within(form).getByRole("button", { name: "Αποθήκευση" })).toBeDisabled();
    expect(api.saveWorkspaceValue).not.toHaveBeenCalledWith("u1", "incomes", expect.anything());

    // One real change: 70 → 80.
    await userEvent.click(within(form).getByRole("button", { name: /^2/ }));
    const amount = within(form).getByLabelText(/Ποσό/) as HTMLInputElement;
    await userEvent.clear(amount);
    await userEvent.type(amount, "80");
    await userEvent.click(within(form).getByRole("button", { name: /^5/ }));
    await userEvent.click(within(form).getByRole("button", { name: "Αποθήκευση" }));
    await waitFor(() => expect(api.saveWorkspaceValue).toHaveBeenCalledWith("u1", "incomes", expect.anything()), { timeout: 2000 });
    const list = api.saveWorkspaceValue.mock.calls.find(([, key]) => key === "incomes")![2] as Income[];
    const allow = incomes.find((i) => i.id === "allow")!;
    // The old form's save: its draft turned back into an income, the same function both use — with the one change.
    const before = draftToIncome(incomeToDraft(allow, (n) => n, NOW), (n) => n)!;
    expect(list.find((i) => i.id === "allow")).toStrictEqual({ ...before, amount: 80 });
    expect(before).toMatchObject({ id: "allow", name: "Επίδομα", kind: "allowance", amount: 70, frequency: "monthly", day: 20, start: "2025-09" });
  });

  it("asks «how often» as a number and a unit from lists on one row, the day from 1–31, with no delete in the form", async () => {
    renderPage();
    await userEvent.click(await screen.findByRole("button", { name: "Επίδομα: ενέργειες" }));
    await userEvent.click(screen.getByRole("menuitem", { name: "Επεξεργασία" }));
    const form = screen.getByRole("dialog");
    expect(within(form).queryByRole("button", { name: /Διαγραφή/ })).toBeNull();
    await userEvent.click(within(form).getByRole("button", { name: /^3/ }));
    const count = within(form).getByRole("combobox", { name: /^Κάθε/ });
    const unit = within(form).getByRole("combobox", { name: "Μονάδα" });
    const offered = async (field: HTMLElement) => {
      await userEvent.click(field);
      const words = screen.getAllByRole("option").map((o) => o.textContent);
      await userEvent.click(field);
      return words;
    };
    const pickUnit = async (option: RegExp) => {
      await userEvent.click(unit);
      await userEvent.click(screen.getByRole("option", { name: option }));
    };
    expect(count.parentElement).toBe(unit.parentElement);
    expect(await offered(count)).toHaveLength(11);
    await pickUnit(/^εβδομάδ/);
    expect(await offered(count)).toHaveLength(3);
    await pickUnit(/^μήν/);
    // The day is a small grid of 1–31, not a 31-row dropdown.
    await userEvent.click(form.querySelector<HTMLButtonElement>("#income-day")!);
    expect(within(within(form).getByRole("listbox")).getAllByRole("option")).toHaveLength(31);
  });

  it("starts every field empty, asks the category (no «είδος») and a name that must be typed, and stores the kind the category means", async () => {
    renderPage();
    await userEvent.click(await screen.findByRole("button", { name: "Νέο έσοδο" }));
    const form = screen.getByRole("dialog");
    for (const input of form.querySelectorAll<HTMLInputElement>('input[type="text"], input:not([type]), textarea')) expect(input.value).toBe("");
    // One question, not two: the kind is not asked.
    expect(within(form).queryByText("Είδος")).toBeNull();
    expect(within(form).queryByRole("radio", { name: /Ενοίκιο/ })).toBeNull();
    // No red before Next; after it, both answers are asked for, and the step holds.
    const name = within(form).getByLabelText(/Όνομα/) as HTMLInputElement;
    expect(name).not.toHaveClass("is-invalid");
    expect(name).toHaveAttribute("placeholder", "π.χ. Μισθός εταιρείας");
    await userEvent.click(within(form).getByRole("button", { name: /Επόμενο/ }));
    expect(within(form).getByRole("button", { name: /^1/ })).toHaveAttribute("aria-current", "step");
    expect(name).toHaveClass("is-invalid");
    expect(within(form).getByText("Διάλεξε την κατηγορία του εσόδου.")).toBeInTheDocument();
    // Picking a category writes no name in.
    await userEvent.click(within(form).getByRole("option", { name: /Ελεύθερος επαγγελματίας/ }));
    expect(name.value).toBe("");
    await userEvent.click(within(form).getByRole("button", { name: /Επόμενο/ }));
    expect(within(form).getByRole("button", { name: /^1/ })).toHaveAttribute("aria-current", "step");
    // «Ιδιαίτερα μαθήματα» is already in the list: a second one is refused (item 86).
    await userEvent.type(name, "  Ιδιαίτερα   μαθήματα πιάνου ");
    await userEvent.click(within(form).getByRole("button", { name: /Επόμενο/ }));
    // «Αλλάζει το ποσό;» starts on «Ναι» (owner, 2026-11-12), so the field is the estimate;
    // «Όχι» makes it the amount. (The account it lands in is asked on this step too, above the amount.)
    const variable = within(form).getByRole("radiogroup", { name: new RegExp(i18n.t("incomes.form.qVariable").replace(/[?;]/g, "")) });
    expect(within(variable).getByRole("radio", { name: /^Ναι/ })).toHaveAttribute("aria-checked", "true");
    expect(within(form).getByLabelText(/^Εκτιμώμενο/)).toBeInTheDocument();
    await userEvent.click(within(variable).getByRole("radio", { name: /^Όχι/ }));
    await userEvent.type(within(form).getByLabelText(/^Ποσό/), "300");
    await userEvent.click(within(form).getByRole("button", { name: /Επόμενο/ }));
    await userEvent.click(form.querySelector<HTMLButtonElement>("#income-day")!);
    await userEvent.click(within(form).getByRole("option", { name: "5 του μήνα" }));
    await userEvent.click(within(form).getByRole("button", { name: /Επόμενο/ }));
    // A break? starts on «Ναι» (owner, 2026-11-12). Your salary? «Μισθός» already is — «Ναι» would
    // take that from it — so it is asked, neither answer chosen; Next says so.
    // Every yes/no but «Σταματάει κάποτε;», which has its own answer (`YesNoChoice`, labelled by its question).
    const notTheEndsQuestion = (r: HTMLElement) => {
      const id = r.closest("[role=radiogroup]")?.getAttribute("aria-labelledby");
      return !id || document.getElementById(id)?.textContent?.trim() !== i18n.t("incomes.form.ends");
    };
    const [pauseYes, salaryYes] = within(form).getAllByRole("radio", { name: /^Ναι/ }).filter(notTheEndsQuestion);
    expect(pauseYes).toHaveAttribute("aria-checked", "true");
    expect(salaryYes).toHaveAttribute("aria-checked", "false");
    await userEvent.click(within(form).getByRole("button", { name: /Επόμενο/ }));
    expect(within(form).getAllByText("Διάλεξε Ναι ή Όχι")).toHaveLength(1);
    for (const no of within(form).getAllByRole("radio", { name: /^Όχι/ }).filter(notTheEndsQuestion)) await userEvent.click(no);
    await userEvent.click(within(form).getByRole("button", { name: /Επόμενο/ }));
    expect(checkRows()).toContainEqual([expect.stringContaining("Ελεύθερος επαγγελματίας"), "Κατηγορία"]);
    await userEvent.click(within(form).getByRole("button", { name: "Αποθήκευση" }));
    // Stored cleaned, under the category picked, with the kind that category means («work»).
    await waitFor(() => expect(api.saveWorkspaceValue).toHaveBeenCalledWith("u1", "incomes", expect.arrayContaining([expect.objectContaining({ name: "Ιδιαίτερα μαθήματα πιάνου", categoryId: "c-free", kind: "work", amount: 300, day: 5 })])), { timeout: 2000 });
  });

  it("does not let a new income skip ahead before its amount is filled in", async () => {
    renderPage();
    await userEvent.click(await screen.findByRole("button", { name: "Νέο έσοδο" }));
    const form = screen.getByRole("dialog");
    expect(within(form).getByRole("button", { name: /^3/ })).toBeDisabled();
    await userEvent.click(within(form).getByRole("option", { name: /Ελεύθερος επαγγελματίας/ }));
    await userEvent.type(within(form).getByLabelText(/Όνομα/), "Μαθήματα");
    await userEvent.click(within(form).getByRole("button", { name: /Επόμενο/ }));
    expect(within(form).getByRole("button", { name: /^2/ })).toHaveAttribute("aria-current", "step");
    await userEvent.click(within(form).getByRole("button", { name: /Επόμενο/ }));
    // Still on the amount, which is asked for.
    expect(within(form).getByRole("button", { name: /^2/ })).toHaveAttribute("aria-current", "step");
  });
});

describe("the add on every view", () => {
  it.each(["overview", "record", "manage", "all"] as const)("«%s» has the «+», and it opens the new-income form", async (view) => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <IncomesPage view={view} />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    const add = await screen.findByRole("button", { name: "Νέο έσοδο" });
    expect(add).toHaveAttribute("title", "Νέο έσοδο");
    await userEvent.click(add);
    expect(within(screen.getByRole("dialog")).getByRole("button", { name: /^1/ })).toHaveAttribute("aria-current", "step");
  });
});

describe("an empty page", () => {
  const found = [d(5, 29), d(6, 30), d(7, 30), d(8, 31), d(9, 25)].map((date) => tx(1450, date, { categoryId: "c-salary" }));

  beforeEach(() => {
    api.transactions = found;
    api.user = { workspace: { "money-accounts": accounts }, baseCurrency: "EUR", currency: "EUR" };
  });

  it("offers the salary found in the records and opens the form filled in, saving nothing on its own", async () => {
    renderPage();
    expect(await screen.findByText(/Μισθός 1\.450,00\s?€ γύρω στις 30/)).toBeInTheDocument();
    expect(screen.getByText(/5 μήνες στη σειρά/)).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Πρόσθεσέ τον" }));
    const sheet = await screen.findByRole("dialog");
    // Nothing written in for you: the name starts empty and must be typed; the category is the salary's.
    expect((within(sheet).getByLabelText(/Όνομα/) as HTMLInputElement).value).toBe("");
    expect(within(sheet).getByRole("option", { name: /Μισθός/ })).toHaveAttribute("aria-selected", "true");
    await userEvent.type(within(sheet).getByLabelText(/Όνομα/), "Μισθός");
    // The amount is the next step's, already filled in.
    await userEvent.click(within(sheet).getByRole("button", { name: /Επόμενο/ }));
    // («Αλλάζει το ποσό;» starts on «Ναι», so the field reads «Εκτιμώμενο ποσό».)
    expect(within(sheet).getByPlaceholderText("0,00")).toHaveValue("1450");
    expect(api.saveWorkspaceValue).not.toHaveBeenCalledWith("u1", "incomes", expect.anything());
  });

  it("remembers «Όχι» for that salary", async () => {
    renderPage();
    await userEvent.click(await screen.findByRole("button", { name: "Όχι" }));
    expect(screen.queryByText(/γύρω στις 30/)).not.toBeInTheDocument();
    await waitFor(() => expect(api.saveWorkspaceValue).toHaveBeenCalledWith("u1", "incomes-declined-salary", ["1450@30"]), { timeout: 2000 });
    expect(api.saveWorkspaceValue).not.toHaveBeenCalledWith("u1", "incomes", expect.anything());
  });
});
