import { describe, it, expect, vi, beforeAll } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18n from "../../i18n";
import { checkChanges, checkRows, checkText } from "../../test/formCheck";
import AccountModal from "./AccountModal";
import type { MoneyAccount } from "./accountsUtils";
import { markedLabels } from "../../test/requiredMarks";

// The account form as a short wizard: «What» → «Details» → «Review». What it
// saves must be the draft the one-page form saved — written out here by hand.

vi.mock("../../shared/hooks/useCurrencyConverter", () => ({ useCurrencyConverter: () => ({ format: (n: number) => `€${n.toFixed(2)}`, baseCurrency: "EUR" }) }));
// The accounts already held, as the name check reads them (no read of its own).
const held = vi.hoisted(() => ({ accounts: [] as unknown[] }));
vi.mock("../../shared/hooks/useCachedList", () => ({ useCachedWorkspaceList: () => held.accounts }));
vi.mock("../../shared/hooks/useOfflineGuard", () => ({ useOfflineGuard: () => ({ locked: false, reason: "" }) }));

beforeAll(async () => {
  await i18n.changeLanguage("en");
});

const next = () => userEvent.click(screen.getByRole("button", { name: /^Next/ }));
const current = () => document.querySelector("[aria-current=step]")?.textContent;

describe("adding an account", () => {
  it("walks what → details → review, holding at each until it is filled in", async () => {
    const onSave = vi.fn();
    render(<AccountModal baseCurrency="EUR" onSave={onSave} onClose={() => {}} />);
    await next();
    expect(current()).toMatch(/What/);
    await userEvent.type(screen.getByLabelText("Name"), "  Revolut ");
    await next();
    expect(current()).toMatch(/Details/);
    await next();
    expect(current()).toMatch(/Details/); // what it holds is asked
    await userEvent.type(screen.getByLabelText("Holds now"), "1.500,50");
    await userEvent.click(screen.getByRole("button", { name: /purple/i }));
    // Debit or Credit is asked of a card, and must be answered.
    await userEvent.click(screen.getByRole("radio", { name: /^Debit/ }));
    expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
    await next();
    expect(current()).toMatch(/Review/);
    // The review shows the figure that will be saved, not the characters typed.
    expect(checkText()).toContain("Revolut€1500.50Holds now");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(onSave).toHaveBeenCalledWith({ name: "Revolut", kind: "bank", amount: 1500.5, color: "purple", belowZero: false });
  });

  it("opens with no error showing, and a later step is not red because an earlier one was tried", async () => {
    render(<AccountModal baseCurrency="EUR" onSave={() => {}} onClose={() => {}} />);
    expect(screen.getByLabelText("Name")).not.toHaveClass("is-invalid");
    await next();
    expect(screen.getByLabelText("Name")).toHaveClass("is-invalid");
    expect(screen.getByLabelText("Name").nextElementSibling).toHaveTextContent("Name is required");
    await userEvent.type(screen.getByLabelText("Name"), "Revolut");
    await next();
    expect(current()).toMatch(/Details/);
    // Arrived on «Details» with the amount still empty: not red until Next is pressed here.
    expect(screen.getByLabelText("Holds now")).not.toHaveClass("is-invalid");
    await next();
    expect(screen.getByLabelText("Holds now")).toHaveClass("is-invalid");
  });

  it("cash: no card finish, and nothing asked about going below 0 — cash never can", async () => {
    const onSave = vi.fn();
    render(<AccountModal baseCurrency="EUR" onSave={onSave} onClose={() => {}} />);
    await userEvent.click(screen.getByRole("button", { name: /Cash/ }));
    await userEvent.type(screen.getByLabelText("Name"), "Wallet");
    await next();
    await userEvent.type(screen.getByLabelText("Holds now"), "0");
    expect(screen.queryByRole("radiogroup")).toBeNull();
    await next();
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(onSave).toHaveBeenCalledWith({ name: "Wallet", kind: "cash", amount: 0, color: undefined });
  });

  it("a card: Debit or Credit starts unanswered, each says what it is, and Next asks for one", async () => {
    render(<AccountModal baseCurrency="EUR" onSave={() => {}} onClose={() => {}} />);
    await userEvent.type(screen.getByLabelText("Name"), "Revolut");
    await next();
    await userEvent.type(screen.getByLabelText("Holds now"), "10");
    expect(screen.getByRole("radiogroup", { name: "What card is it?" })).toHaveAttribute("aria-required", "true");
    expect(screen.getByRole("radio", { name: /^Debit\s*You spend only what it holds\.$/ })).toHaveAttribute("aria-checked", "false");
    expect(screen.getByRole("radio", { name: /^Credit\s*You spend now and pay later\.$/ })).toHaveAttribute("aria-checked", "false");
    // The limit is a credit card's.
    expect(screen.queryByLabelText(/Card limit/)).toBeNull();
    expect(screen.queryByText("Pick Debit or Credit")).toBeNull();
    await next();
    expect(current()).toMatch(/Details/);
    expect(screen.getByText("Pick Debit or Credit")).toBeInTheDocument();
  });

  it("Credit with a limit of 1.500: saved as down to −1,500, said so on the review", async () => {
    const onSave = vi.fn();
    render(<AccountModal baseCurrency="EUR" onSave={onSave} onClose={() => {}} />);
    await userEvent.type(screen.getByLabelText("Name"), "Visa");
    await next();
    await userEvent.type(screen.getByLabelText("Holds now"), "0");
    await userEvent.click(screen.getByRole("radio", { name: /^Credit/ }));
    await userEvent.type(screen.getByLabelText(/Card limit/), "1.500");
    await next();
    expect(checkRows().map(([answer]) => answer)).toContain("Credit: can go below 0, down to −€1500.00");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(onSave).toHaveBeenCalledWith({ name: "Visa", kind: "bank", amount: 0, color: "blue", belowZero: true, belowZeroLimit: 1500 });
  });

  it("Credit with no limit: saved without one; a limit that is not above 0 is refused", async () => {
    const onSave = vi.fn();
    render(<AccountModal baseCurrency="EUR" onSave={onSave} onClose={() => {}} />);
    await userEvent.type(screen.getByLabelText("Name"), "Visa");
    await next();
    await userEvent.type(screen.getByLabelText("Holds now"), "0");
    await userEvent.click(screen.getByRole("radio", { name: /^Credit/ }));
    await userEvent.type(screen.getByLabelText(/Card limit/), "0");
    await next();
    expect(current()).toMatch(/Details/);
    expect(screen.getByText("Type an amount above 0, or leave it empty.")).toBeInTheDocument();
    await userEvent.clear(screen.getByLabelText(/Card limit/));
    await next();
    expect(checkRows().map(([answer]) => answer)).toContain("Credit: can go below 0, no limit");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(onSave).toHaveBeenCalledWith({ name: "Visa", kind: "bank", amount: 0, color: "blue", belowZero: true });
  });
});

describe("editing an account", () => {
  const account: MoneyAccount = { id: "a1", name: "Eurobank", kind: "bank", main: true, color: "teal", belowZero: false } as MoneyAccount;

  it("jumps to the review and saves the same account back; «main» is no longer asked", async () => {
    const onSave = vi.fn();
    render(<AccountModal account={account} defaultColor="teal" baseCurrency="EUR" onSave={onSave} onClose={() => {}} />);
    await userEvent.click(screen.getByRole("button", { name: /Details/ }));
    expect(screen.queryByText(/main/i)).toBeNull();
    expect(screen.getByRole("radio", { name: /^Debit/ })).toHaveAttribute("aria-checked", "true");
    await userEvent.click(screen.getByRole("button", { name: /Review/ }));
    // Nothing changed: nothing to save.
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
    await userEvent.click(screen.getByRole("button", { name: /What/ }));
    await userEvent.type(screen.getByLabelText("Name"), " Pro");
    await userEvent.click(screen.getByRole("button", { name: /Review/ }));
    expect(checkChanges()).toEqual([["Name", "Eurobank", "Eurobank Pro"]]);
    // Debit is an answer that matters: the card never goes below zero.
    expect(checkRows().map(([answer]) => answer)).toContain("Debit: never goes below 0");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(onSave).toHaveBeenCalledWith({ name: "Eurobank Pro", kind: "bank", amount: undefined, color: "teal", belowZero: false });
  });

  it("a debit card made credit: the check says what changes, and it may go below 0 from then on; back to debit, the limit is not kept", async () => {
    const onSave = vi.fn();
    render(<AccountModal account={account} defaultColor="teal" baseCurrency="EUR" onSave={onSave} onClose={() => {}} />);
    await userEvent.click(screen.getByRole("button", { name: /Details/ }));
    await userEvent.click(screen.getByRole("radio", { name: /^Credit/ }));
    await userEvent.type(screen.getByLabelText(/Card limit/), "1500");
    await userEvent.click(screen.getByRole("button", { name: /Review/ }));
    expect(checkChanges()).toEqual([["Card type", "Debit", "Credit, limit €1500.00"]]);
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(onSave).toHaveBeenLastCalledWith(expect.objectContaining({ belowZero: true, belowZeroLimit: 1500 }));

    await userEvent.click(screen.getByRole("button", { name: /Details/ }));
    await userEvent.click(screen.getByRole("radio", { name: /^Debit/ }));
    expect(screen.queryByLabelText(/Card limit/)).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: /Review/ }));
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
  });

  it("a card from before the question is asked it on its next edit", async () => {
    const onSave = vi.fn();
    render(<AccountModal account={{ id: "a2", name: "Alpha", kind: "bank" } as MoneyAccount} baseCurrency="EUR" onSave={onSave} onClose={() => {}} />);
    await userEvent.type(screen.getByLabelText("Name"), " 2");
    await userEvent.click(screen.getByRole("button", { name: /Review/ }));
    // Sent back to «Details», where the question waits.
    expect(current()).toMatch(/Details/);
    expect(screen.getByText("Pick Debit or Credit")).toBeInTheDocument();
    expect(onSave).not.toHaveBeenCalled();
  });

  it("No change, no Save: a trailing space is no change, a new finish is, and the old finish back is none again", async () => {
    const onSave = vi.fn();
    render(<AccountModal account={account} defaultColor="teal" baseCurrency="EUR" onSave={onSave} onClose={() => {}} />);
    await userEvent.type(screen.getByLabelText("Name"), " ");
    await userEvent.click(screen.getByRole("button", { name: /Review/ }));
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
    expect(screen.getByText("Nothing has changed")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: /Details/ }));
    await userEvent.click(screen.getByRole("button", { name: /purple/i }));
    await userEvent.click(screen.getByRole("button", { name: /Review/ }));
    expect(screen.getByRole("button", { name: "Save" })).toBeEnabled();
    expect(checkChanges()).toEqual([[expect.any(String), expect.stringMatching(/teal/i), expect.stringMatching(/purple/i)]]);
    expect(screen.queryByText("Nothing has changed")).toBeNull();

    await userEvent.click(screen.getByRole("button", { name: /Details/ }));
    await userEvent.click(screen.getByRole("button", { name: /teal/i }));
    await userEvent.click(screen.getByRole("button", { name: /Review/ }));
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
    // Enter on the review submits the form: still nothing written.
    await userEvent.keyboard("{Enter}");
    expect(onSave).not.toHaveBeenCalled();
  });

  it("offers no delete: the card's own window has it", () => {
    render(<AccountModal account={account} baseCurrency="EUR" onSave={vi.fn()} onClose={() => {}} />);
    expect(screen.queryByRole("button", { name: /delete/i })).toBeNull();
  });
});

describe("the name check", () => {
  it("refuses another card's name — after Next, not while typing — and only suggests a similar one", async () => {
    held.accounts = [{ id: "a1", name: "Alpha Bank", kind: "bank" }];
    render(<AccountModal baseCurrency="EUR" onSave={() => {}} onClose={() => {}} />);
    await userEvent.type(screen.getByLabelText("Name"), " alpha  BANK");
    expect(screen.queryByTestId("name-exists")).toBeNull();
    await next();
    expect(current()).toMatch(/What/);
    expect(screen.getByTestId("name-exists")).toHaveTextContent("Already exists: Alpha Bank");

    await userEvent.clear(screen.getByLabelText("Name"));
    await userEvent.type(screen.getByLabelText("Name"), "Alfa Bank");
    expect(screen.getByTestId("name-similar")).toHaveTextContent("Did you mean “Alpha Bank”?");
    await next();
    expect(current()).toMatch(/Details/);
    held.accounts = [];
  });

  it("an edit keeps its own name", async () => {
    held.accounts = [{ id: "a1", name: "Alpha Bank", kind: "bank" }];
    render(<AccountModal account={{ id: "a1", name: "Alpha Bank", kind: "bank" } as MoneyAccount} baseCurrency="EUR" onSave={() => {}} onClose={() => {}} />);
    await next();
    expect(current()).toMatch(/Details/);
    expect(screen.queryByTestId("name-exists")).toBeNull();
    held.accounts = [];
  });
});

describe("the account form's required fields", () => {
  it("a new card: its name, what it holds and Debit or Credit — the kind and the colour always have an answer", async () => {
    render(<AccountModal baseCurrency="EUR" onSave={() => {}} onClose={() => {}} />);
    const dialog = screen.getByRole("dialog");
    expect(markedLabels(dialog)).toEqual(["Name"]);
    expect(screen.getByLabelText("Name")).toHaveAttribute("aria-required", "true");
    await userEvent.type(screen.getByLabelText("Name"), "Revolut");
    await next();
    expect(markedLabels(dialog)).toEqual(["Holds now", "What card is it?"]);
    expect(screen.getByLabelText("Holds now")).toHaveAttribute("aria-required", "true");
    expect(screen.getByRole("radiogroup")).toHaveAttribute("aria-required", "true");
  });

  it("cash: only what it holds", async () => {
    render(<AccountModal baseCurrency="EUR" onSave={() => {}} onClose={() => {}} />);
    await userEvent.click(screen.getByRole("button", { name: /Cash/ }));
    await userEvent.type(screen.getByLabelText("Name"), "Wallet");
    await next();
    expect(markedLabels(screen.getByRole("dialog"))).toEqual(["Holds now"]);
  });
});

