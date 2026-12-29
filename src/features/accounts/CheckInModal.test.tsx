import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEventBase from "@testing-library/user-event";
import i18n from "../../i18n";
import CheckInModal from "./CheckInModal";
import type { MoneyAccount, PendingRecord } from "./accountsUtils";
import type { Transaction } from "../../shared/types/IndexTypes";
import { markedLabels } from "../../test/requiredMarks";

// The bank update: what each place holds now, against what the app expects.

vi.mock("../debts/useDebts", () => ({ useDebts: () => ({ data: [] }) }));
vi.mock("./useGapRecords", () => ({ useSaveGapRecords: () => ({ mutateAsync: vi.fn(), isPending: false }), gapNewId: () => "new" }));
vi.mock("../../shared/hooks/useAuth", () => ({ useAuth: () => ({ currentUser: { uid: "u" } }) }));
vi.mock("../../shared/hooks/useCurrencyConverter", () => ({ useCurrencyConverter: () => ({ baseCurrency: "EUR", displayCurrency: "EUR" }) }));

const userEvent = userEventBase.setup({ delay: null });
const euro = (n: number) => `€${n.toFixed(2)}`;
const accounts: MoneyAccount[] = [
  { id: "alpha", name: "Alpha", kind: "bank", main: true },
  { id: "cash", name: "Cash", kind: "cash" },
];
const expected = { alpha: 1842.3, cash: 80 }; // together 1922.30

beforeAll(() => {
  window.matchMedia ??= ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false })) as unknown as typeof window.matchMedia;
});
beforeEach(async () => {
  await i18n.changeLanguage("en");
});

function open(over: Partial<Parameters<typeof CheckInModal>[0]> = {}) {
  const onSave = vi.fn();
  const onClose = vi.fn();
  const dialog = (more: typeof over = {}) => (
    <CheckInModal accounts={accounts} expected={expected} tones={{}} baseCurrency="EUR" formatCurrency={euro} categories={[]} onSave={onSave} onClose={onClose} {...over} {...more} />
  );
  const { rerender } = render(dialog());
  return { onSave, onClose, now: (more: typeof over) => rerender(dialog(more)) };
}
const box = (name: RegExp) => screen.getByRole("textbox", { name });
const retype = async (name: RegExp, text: string) => {
  await userEvent.clear(box(name));
  if (text) await userEvent.type(box(name), text);
};
const save = () => userEvent.click(screen.getByRole("button", { name: "Save" }));

describe("updating the banks", () => {
  it("opens on what the app expects, and saved untouched keeps those very figures", async () => {
    const { onSave } = open();
    expect(box(/Alpha/)).toHaveValue("1842.30");
    expect(box(/Cash/)).toHaveValue("80.00");
    expect(screen.getByText("expected €1842.30")).toBeInTheDocument();
    expect(screen.getByText("Expected €1922.30 · you have €1922.30")).toBeInTheDocument();
    expect(screen.getByText("✓ All written down")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Know where/ })).not.toBeInTheDocument();
    await save();
    expect(onSave).toHaveBeenCalledExactlyOnceWith({ alpha: 1842.3, cash: 80 });
  });

  it("another device's figure comes while it is open: the box nobody typed in takes it and says so, the typed one stays", async () => {
    const { onSave, now } = open();
    await retype(/Cash/, "75");
    now({ expected: { alpha: 1700, cash: 60 } });
    expect(box(/Alpha/)).toHaveValue("1700.00");
    expect(screen.getByRole("status")).toHaveTextContent("Just updated, it was €1842.30");
    // Typed: kept, against what is expected now.
    expect(box(/Cash/)).toHaveValue("75");
    expect(screen.getByText("+€15.00 from €60.00")).toBeInTheDocument();
    expect(screen.getByText("Expected €1760.00 · you have €1775.00")).toBeInTheDocument();
    await save();
    expect(onSave).toHaveBeenCalledExactlyOnceWith({ alpha: 1700, cash: 75 });
  });

  it("a box emptied by hand stays empty when a new figure comes", async () => {
    const { onSave, now } = open();
    await retype(/Alpha/, "");
    now({ expected: { alpha: 1700, cash: 80 } });
    expect(box(/Alpha/)).toHaveValue("");
    await save();
    expect(onSave).not.toHaveBeenCalled();
  });

  it("less than expected: the row, the foot and the hint all say the same 42.30 is without a record", async () => {
    const { onSave } = open();
    await retype(/Alpha/, "1800");
    expect(screen.getByText("−€42.30 from €1842.30")).toBeInTheDocument();
    expect(screen.getByText("Expected €1922.30 · you have €1880.00")).toBeInTheDocument();
    expect(screen.getByText("Without a record −€42.30")).toBeInTheDocument();
    expect(screen.getByText(/Kept as “without a record”/)).toBeInTheDocument();
    await save();
    expect(onSave).toHaveBeenCalledWith({ alpha: 1800, cash: 80 });
  });

  it("more than expected: it came in unrecorded", async () => {
    open();
    await retype(/Cash/, "100.5");
    expect(screen.getByText("+€20.50 from €80.00")).toBeInTheDocument();
    expect(screen.getByText("Came in unrecorded +€20.50")).toBeInTheDocument();
    expect(screen.getByText(/More than expected/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Know where it came from?" })).toBeInTheDocument();
  });

  it("50 gone from the bank and found in the pocket: each row says its own, the total none", async () => {
    const { onSave } = open();
    await retype(/Alpha/, "1792.30");
    await retype(/Cash/, "130");
    expect(screen.getByText("−€50.00 from €1842.30")).toBeInTheDocument();
    expect(screen.getByText("+€50.00 from €80.00")).toBeInTheDocument();
    expect(screen.getByText("✓ All written down")).toBeInTheDocument();
    expect(screen.queryByText(/Kept as “without a record”|More than expected/)).not.toBeInTheDocument();
    await save();
    expect(onSave).toHaveBeenCalledWith({ alpha: 1792.3, cash: 130 });
  });

  it("adds cents without leaving a crumb behind", async () => {
    // 0.10 + 0.20 is 0.30000000000000004 to a computer.
    open({ expected: { alpha: 0.1, cash: 0.2 } });
    await retype(/Alpha/, "0.3");
    await retype(/Cash/, "0");
    expect(screen.getByText("✓ All written down")).toBeInTheDocument();
  });

  it("an empty place and one below zero are figures like any other", async () => {
    const { onSave } = open();
    await retype(/Alpha/, "-120.50");
    await retype(/Cash/, "0");
    // −120.50 − 1922.30
    expect(screen.getByText("Without a record −€2042.80")).toBeInTheDocument();
    await save();
    expect(onSave).toHaveBeenCalledWith({ alpha: -120.5, cash: 0 });
  });
});

describe("what it refuses", () => {
  it("a box emptied: nothing is saved, only that box says an amount is needed, and filling it lets it through", async () => {
    const { onSave } = open();
    await retype(/Cash/, "");
    expect(box(/Cash/)).not.toHaveClass("is-invalid");
    expect(screen.getByText("Expected €1922.30 · you have —")).toBeInTheDocument();
    await save();
    expect(onSave).not.toHaveBeenCalled();
    expect(box(/Cash/)).toHaveClass("is-invalid");
    expect(box(/Alpha/)).not.toHaveClass("is-invalid");
    await userEvent.type(box(/Cash/), "75");
    expect(box(/Cash/)).not.toHaveClass("is-invalid");
    await save();
    expect(onSave).toHaveBeenCalledExactlyOnceWith({ alpha: 1842.3, cash: 75 });
  });

  it("words instead of a figure turn red as the field is left, and are not saved", async () => {
    const { onSave } = open();
    await retype(/Cash/, "about 80");
    expect(box(/Cash/)).not.toHaveClass("is-invalid");
    fireEvent.blur(box(/Cash/));
    expect(box(/Cash/)).toHaveClass("is-invalid");
    expect(box(/Cash/).closest(".input-group")).toHaveTextContent(i18n.t("validation.amountNumber"));
    await save();
    expect(onSave).not.toHaveBeenCalled();
  });

  it("every place carries the star: all of them are read", () => {
    open();
    expect(markedLabels()).toEqual(["Alpha", "Cash"]);
  });

  it("Cancel leaves without saving", async () => {
    const { onSave, onClose } = open();
    await retype(/Cash/, "10");
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onSave).not.toHaveBeenCalled();
  });
});

describe("the very first update", () => {
  it("expects nothing: empty boxes, a plain total, no talk of differences", async () => {
    const { onSave } = open({ expected: {} });
    expect(screen.getByText("Type what each one holds right now.")).toBeInTheDocument();
    expect(box(/Alpha/)).toHaveValue("");
    expect(screen.getByText("Total —")).toBeInTheDocument();
    await save();
    expect(onSave).not.toHaveBeenCalled();
    expect(box(/Alpha/)).toHaveClass("is-invalid");
    expect(box(/Cash/)).toHaveClass("is-invalid");
    await userEvent.type(box(/Alpha/), "1200");
    await userEvent.type(box(/Cash/), "35.5");
    expect(screen.getByText("Total €1235.50")).toBeInTheDocument();
    expect(screen.queryByText(/Without a record|unrecorded|All written down|Know where|More than expected/)).not.toBeInTheDocument();
    await save();
    expect(onSave).toHaveBeenCalledWith({ alpha: 1200, cash: 35.5 });
  });
});

describe("in Greek", () => {
  it("writes and reads the comma: 1842,30 opens, 1.900,50 is one thousand nine hundred", async () => {
    await i18n.changeLanguage("el");
    const { onSave } = open();
    expect(box(/Alpha/)).toHaveValue("1842,30");
    await retype(/Alpha/, "1.900,50");
    await userEvent.click(screen.getByRole("button", { name: i18n.t("common.save") }));
    expect(onSave).toHaveBeenCalledWith({ alpha: 1900.5, cash: 80 });
  });
});

describe("what the figure already counts", () => {
  const record = (id: string, delta: number, description: string, day: number, assumed = false): PendingRecord => ({ tx: { id, description, date: new Date(2026, 10, day) } as unknown as Transaction, delta, assumed });

  it("lists three records with their sign and day, says which had no card, and counts the rest", () => {
    open({
      pending: {
        alpha: [record("a", -12.4, "Coffee beans", 2), record("b", 300, "", 3, true), record("c", -7, "Parking", 4), record("d", -1, "Hidden one", 5), record("e", -2, "Hidden two", 6)],
      },
    });
    const items = screen.getAllByRole("listitem");
    expect(items.map((li) => li.textContent)).toEqual(["−€12.40 · Coffee beans · 2 Nov", "+€300.00 · no description · 3 Novno card · counted here", "−€7.00 · Parking · 4 Nov"]);
    expect(screen.getByText("and 2 more")).toBeInTheDocument();
    // Nothing is counted in the cash.
    expect(screen.getAllByText("Counted in this figure:")).toHaveLength(1);
  });
});

describe("writing down what the difference was", () => {
  it("opens on that place's own difference, not on the total one", async () => {
    open();
    await retype(/Alpha/, "1800");
    await retype(/Cash/, "100");
    await userEvent.click(screen.getByRole("button", { name: "Know where it went?" }));
    const amount = await screen.findByLabelText("Amount");
    expect(amount).toHaveValue("42.30");
    expect(within(amount.closest(".modal-content") as HTMLElement).getAllByText(/Alpha/).length).toBeGreaterThan(0);
  });

  it("once it is written, the difference closes by itself and the typed figure stays", async () => {
    const { now, onSave } = open();
    await retype(/Alpha/, "1800");
    expect(screen.getByText("Without a record −€42.30")).toBeInTheDocument();
    // The 42.30 record is in: the app now expects 1800 there.
    now({ expected: { alpha: 1800, cash: 80 } });
    expect(box(/Alpha/)).toHaveValue("1800");
    expect(screen.getByText("✓ All written down")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Know where/ })).not.toBeInTheDocument();
    await save();
    expect(onSave).toHaveBeenCalledWith({ alpha: 1800, cash: 80 });
  });
});

describe("coming from a form that had too little", () => {
  it("starts on that account, and says to add back what has already left", async () => {
    open({ focus: "cash", leaves: 50 });
    await waitFor(() => expect(document.getElementById("read-cash")).toHaveFocus());
    expect(screen.getAllByText(/already left/)).toHaveLength(1);
    expect(screen.getByText(/€50\.00 already left\? Add it/)).toBeInTheDocument();
  });

  it("says nothing of it when the reading will hold the money already", () => {
    open({ focus: "cash" });
    expect(screen.queryByText(/already left/)).toBeNull();
  });
});
