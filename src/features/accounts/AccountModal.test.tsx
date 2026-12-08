import { describe, it, expect, vi, beforeAll } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18n from "../../i18n";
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
    // «Can it go below 0?» is asked of a card (R16), and answered.
    await userEvent.click(screen.getByRole("radio", { name: /^No/ }));
    expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
    await next();
    expect(current()).toMatch(/Review/);
    // The review shows the figure that will be saved, not the characters typed.
    expect(screen.getByRole("button", { name: /^Holds nows*€1500.50$/ })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(onSave).toHaveBeenCalledWith({ name: "Revolut", kind: "bank", amount: 1500.5, color: "purple", belowZero: false });
  });

  it("opens with no error showing, and a later step is not red because an earlier one was tried", async () => {
    render(<AccountModal baseCurrency="EUR" onSave={() => {}} onClose={() => {}} />);
    expect(screen.getByLabelText("Name")).not.toHaveClass("is-invalid");
    await next();
    expect(screen.getByLabelText("Name")).toHaveClass("is-invalid");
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

  it("a card: «below 0?» starts unanswered and Next asks for it", async () => {
    render(<AccountModal baseCurrency="EUR" onSave={() => {}} onClose={() => {}} />);
    await userEvent.type(screen.getByLabelText("Name"), "Revolut");
    await next();
    await userEvent.type(screen.getByLabelText("Holds now"), "10");
    expect(screen.getByRole("radio", { name: /^Yes/ })).toHaveAttribute("aria-checked", "false");
    expect(screen.getByRole("radio", { name: /^No/ })).toHaveAttribute("aria-checked", "false");
    expect(screen.queryByText("Pick Yes or No")).toBeNull();
    await next();
    expect(current()).toMatch(/Details/);
    expect(screen.getByText("Pick Yes or No")).toBeInTheDocument();
  });

  it("«Yes» with a limit of 1.500: saved as down to −1,500, said so on the review", async () => {
    const onSave = vi.fn();
    render(<AccountModal baseCurrency="EUR" onSave={onSave} onClose={() => {}} />);
    await userEvent.type(screen.getByLabelText("Name"), "Visa");
    await next();
    await userEvent.type(screen.getByLabelText("Holds now"), "0");
    await userEvent.click(screen.getByRole("radio", { name: /^Yes/ }));
    await userEvent.type(screen.getByLabelText("Limit below 0"), "1.500");
    await next();
    expect(screen.getByRole("button", { name: /Below 0\s*Yes, down to −€1500.00/ })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(onSave).toHaveBeenCalledWith({ name: "Visa", kind: "bank", amount: 0, color: "blue", belowZero: true, belowZeroLimit: 1500 });
  });

  it("«Yes» with no limit: saved without one; a limit that is not above 0 is refused", async () => {
    const onSave = vi.fn();
    render(<AccountModal baseCurrency="EUR" onSave={onSave} onClose={() => {}} />);
    await userEvent.type(screen.getByLabelText("Name"), "Visa");
    await next();
    await userEvent.type(screen.getByLabelText("Holds now"), "0");
    await userEvent.click(screen.getByRole("radio", { name: /^Yes/ }));
    await userEvent.type(screen.getByLabelText("Limit below 0"), "0");
    await next();
    expect(current()).toMatch(/Details/);
    expect(screen.getByText("Type an amount above 0, or leave it empty.")).toBeInTheDocument();
    await userEvent.clear(screen.getByLabelText("Limit below 0"));
    await next();
    expect(screen.getByRole("button", { name: /Below 0\s*Yes, no limit/ })).toBeInTheDocument();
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
    expect(screen.getByRole("radio", { name: /^No/ })).toHaveAttribute("aria-checked", "true");
    await userEvent.click(screen.getByRole("button", { name: /Review/ }));
    // Nothing changed: nothing to save.
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
    await userEvent.click(screen.getByRole("button", { name: /What/ }));
    await userEvent.type(screen.getByLabelText("Name"), " Pro");
    await userEvent.click(screen.getByRole("button", { name: /Review/ }));
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(onSave).toHaveBeenCalledWith({ name: "Eurobank Pro", kind: "bank", amount: undefined, color: "teal", belowZero: false });
  });

  it("a card from before the question is asked it on its next edit", async () => {
    const onSave = vi.fn();
    render(<AccountModal account={{ id: "a2", name: "Alpha", kind: "bank" } as MoneyAccount} baseCurrency="EUR" onSave={onSave} onClose={() => {}} />);
    await userEvent.type(screen.getByLabelText("Name"), " 2");
    await userEvent.click(screen.getByRole("button", { name: /Review/ }));
    // Sent back to «Details», where the question waits.
    expect(current()).toMatch(/Details/);
    expect(screen.getByText("Pick Yes or No")).toBeInTheDocument();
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
    expect(screen.queryByText("Nothing has changed")).toBeNull();

    await userEvent.click(screen.getByRole("button", { name: /Details/ }));
    await userEvent.click(screen.getByRole("button", { name: /teal/i }));
    await userEvent.click(screen.getByRole("button", { name: /Review/ }));
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
    // Enter on the review submits the form: still nothing written.
    await userEvent.keyboard("{Enter}");
    expect(onSave).not.toHaveBeenCalled();
  });

  // Rule 15b (owner, 2026-11-19): the footer's LEFT slot is the bin, a thin
  // rule, then Cancel — the rule is what keeps the two apart (`DialogFooter`);
  // the right slot holds only the way forward.
  it("has the bin far left, a rule, then Cancel, and asks before deleting", async () => {
    const onDelete = vi.fn();
    render(<AccountModal account={account} baseCurrency="EUR" onSave={vi.fn()} onDelete={onDelete} onClose={() => {}} />);
    const footer = document.querySelector(".modal-footer") as HTMLElement;
    const [left, group] = Array.from(footer.children) as HTMLElement[];
    const [bin, cancel] = within(left).getAllByRole("button");
    expect(bin).toHaveAccessibleName("Delete account");
    expect(cancel).toHaveTextContent("Cancel");
    // The rule sits between them, not in the gap between the two slots.
    expect(bin.nextElementSibling).toHaveAttribute("aria-hidden");
    expect(bin.nextElementSibling!.nextElementSibling).toBe(cancel);
    expect(within(group).queryByText("Cancel")).toBeNull();
    await userEvent.click(bin);
    expect(onDelete).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(onDelete).toHaveBeenCalledOnce();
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
  it("a new card: its name, what it holds and «below 0?» — the kind and the colour always have an answer", async () => {
    render(<AccountModal baseCurrency="EUR" onSave={() => {}} onClose={() => {}} />);
    const dialog = screen.getByRole("dialog");
    expect(markedLabels(dialog)).toEqual(["Name"]);
    expect(screen.getByLabelText("Name")).toHaveAttribute("aria-required", "true");
    await userEvent.type(screen.getByLabelText("Name"), "Revolut");
    await next();
    expect(markedLabels(dialog)).toEqual(["Holds now", "Can this card go below 0?"]);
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

