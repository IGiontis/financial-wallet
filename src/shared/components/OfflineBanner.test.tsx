import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import i18n from "../../i18n";
import { OfflineBanner } from "./OfflineBanner";

const at = vi.hoisted(() => ({ online: true, money: {} as Record<string, unknown> }));
vi.mock("../hooks/useOnlineStatus", () => ({ useOnlineStatus: () => at.online }));
vi.mock("../hooks/useCurrencyConverter", () => ({ useCurrencyConverter: () => at.money }));

const EURO = { baseCurrency: "EUR", displayCurrency: "EUR" };
beforeEach(async () => {
  at.online = true;
  at.money = EURO;
  await i18n.changeLanguage("en");
});

describe("the strip along the bottom", () => {
  it("is not there with a connection and nothing to say, old rates included", () => {
    const { rerender } = render(<OfflineBanner />);
    expect(screen.queryByRole("status")).toBeNull();
    at.money = { baseCurrency: "EUR", displayCurrency: "GBP", ratesAsOf: new Date(2026, 11, 20) };
    rerender(<OfflineBanner />);
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("with a connection, says a rate did not come and which currency the amounts are in", () => {
    at.money = { ...EURO, ratesMissing: "CHF" };
    render(<OfflineBanner />);
    expect(screen.getByRole("status")).toHaveTextContent("No exchange rate for CHF — amounts are shown and typed in EUR.");
    expect(screen.getByRole("status")).not.toHaveTextContent(i18n.t("common.offline"));
  });

  it("with none, says so, and how old the rates are", () => {
    at.online = false;
    at.money = { baseCurrency: "EUR", displayCurrency: "GBP", ratesAsOf: new Date(2026, 11, 20) };
    render(<OfflineBanner />);
    expect(screen.getByRole("status")).toHaveTextContent(i18n.t("common.offline"));
    expect(screen.getByRole("status")).toHaveTextContent(/Rates from .*20/);
  });
});
