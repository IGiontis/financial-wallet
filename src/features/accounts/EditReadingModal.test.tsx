import { describe, it, expect, vi, beforeAll } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18n from "../../i18n";
import EditReadingModal from "./EditReadingModal";
import type { MoneyAccount } from "./accountsUtils";

// R45: correcting a bank reading. Save is always pressable — pressed with a
// box emptied it writes nothing, and that box turns red and says what it
// needs. Nothing changed is the one grey, with its hint.

const accounts = [
  { id: "alpha", name: "Alpha", kind: "bank" },
  { id: "cash", name: "Cash", kind: "cash" },
] as MoneyAccount[];

vi.mock("../../shared/hooks/useCurrencyConverter", () => ({
  useCurrencyConverter: () => ({ format: (n: number) => `€${n.toFixed(2)}`, displayCurrency: "EUR", baseCurrency: "EUR", symbol: "€" }),
}));

beforeAll(async () => {
  await i18n.changeLanguage("en");
});

function open() {
  const onSave = vi.fn();
  render(
    <EditReadingModal
      accounts={accounts}
      amounts={{ alpha: 1200, cash: 80 }}
      dateLabel="1 Dec"
      tones={{}}
      baseCurrency="EUR"
      formatCurrency={(n) => `€${n.toFixed(2)}`}
      gapFor={() => 0}
      onSave={onSave}
      onClose={() => {}}
    />,
  );
  return onSave;
}

describe("correcting a reading", () => {
  it("opened as it is: Save is grey, with «Nothing has changed»", () => {
    open();
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
    expect(screen.getByText("Nothing has changed")).toBeInTheDocument();
  });

  it("a box emptied: Save still presses, writes nothing, and the box says it needs an amount", async () => {
    const onSave = open();
    const alpha = screen.getByLabelText(/Alpha/);
    await userEvent.clear(alpha);
    const save = screen.getByRole("button", { name: "Save" });
    expect(save).toBeEnabled();
    await userEvent.click(save);
    expect(onSave).not.toHaveBeenCalled();
    expect(alpha).toHaveClass("is-invalid");
    expect(screen.getByText("Amount is required")).toBeInTheDocument();
  });

  it("a real change saves the figures typed — 1.150 and the cash as it was", async () => {
    const onSave = open();
    const alpha = screen.getByLabelText(/Alpha/);
    await userEvent.clear(alpha);
    await userEvent.type(alpha, "1150");
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(onSave).toHaveBeenCalledWith({ alpha: 1150, cash: 80 });
  });
});
