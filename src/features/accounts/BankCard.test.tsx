import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { BankCard } from "./BankCard";

vi.mock("../../shared/hooks/useCurrencyConverter", () => ({ useCurrencyConverter: () => ({ displayCurrency: "GBP" }) }));

describe("BankCard", () => {
  it("draws cash as a wallet: the user's own currency on the note, a clasp, no card chip", () => {
    const { container } = render(<BankCard name="Μετρητά" kind="cash" finish="cash" amount="527,32" note="εκτίμηση" />);
    expect(container.querySelector("[class*=seal]")).toHaveTextContent("£");
    expect(container.querySelector("[class*=strap]")).toBeInTheDocument();
    expect(container.querySelector("[class*=chip]")).toBeNull();
    expect(screen.getByText("Μετρητά")).toBeInTheDocument();
    expect(screen.getByText("527,32")).toBeInTheDocument();
  });

  it("draws a bank as a card, with a chip and nothing of the wallet", () => {
    const { container } = render(<BankCard name="Alpha Bank" kind="bank" finish="blue" amount="10,00" />);
    expect(container.querySelector("[class*=chip]")).toBeInTheDocument();
    expect(container.querySelector("[class*=seal], [class*=strap]")).toBeNull();
  });
});
