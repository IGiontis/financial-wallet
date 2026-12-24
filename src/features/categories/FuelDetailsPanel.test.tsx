import { describe, it, expect, vi, beforeAll } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18n from "../../i18n";
import { FuelDetailsPanel } from "./FuelDetailsPanel";

// The fuel type is a `SelectField`: the stored word, not the shown one, reaches the form,
// and leaving it unanswered marks it touched — opening its list does not.

vi.mock("../../shared/hooks/useCurrencyConverter", () => ({ useCurrencyConverter: () => ({ format: (n: number) => String(n), displayCurrency: "EUR", symbol: "€" }) }));

beforeAll(async () => {
  window.matchMedia = ((query: string) => ({ matches: false, media: query, addEventListener: () => {}, removeEventListener: () => {} })) as unknown as typeof window.matchMedia;
  await i18n.changeLanguage("en");
});

const setup = (touched = false) => {
  const setFieldValue = vi.fn();
  const setFieldTouched = vi.fn();
  render(
    <FuelDetailsPanel
      fuelType=""
      pricePerUnit=""
      quantity=""
      odometer=""
      place=""
      errors={{ fuelType: "validation.fuelTypeRequired" }}
      touched={{ fuelType: touched }}
      setFieldValue={setFieldValue}
      setFieldTouched={setFieldTouched}
    />,
  );
  return { setFieldValue, setFieldTouched, field: screen.getByRole("combobox", { name: /^Fuel type/ }) };
};

describe("the fuel type", () => {
  it("offers every fuel and hands the form its stored word", async () => {
    const { setFieldValue, field } = setup();
    expect(field).toHaveAttribute("aria-required", "true");
    await userEvent.click(field);
    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual(["fuelTypeSelect", "fuelPetrol", "fuelDiesel", "fuelLpg", "fuelCng", "fuelElectric"].map((key) => i18n.t(`transactions.${key}`)));
    await userEvent.click(screen.getByRole("option", { name: i18n.t("transactions.fuelDiesel") }));
    expect(setFieldValue.mock.calls).toEqual([["fuelType", "diesel"]]);
  });

  it("is touched when it is left, not while its list is open", async () => {
    const { setFieldTouched, field } = setup();
    await userEvent.click(field);
    expect(setFieldTouched).not.toHaveBeenCalled();
    await userEvent.keyboard("{Escape}");
    expect(setFieldTouched).not.toHaveBeenCalled();
    await userEvent.tab();
    expect(setFieldTouched).toHaveBeenCalledWith("fuelType", true);
  });

  it("left unanswered, turns red with what it needs under it", () => {
    const { field } = setup(true);
    expect(field).toHaveClass("is-invalid");
    expect(field.nextElementSibling).toHaveClass("invalid-feedback");
    expect(field.nextElementSibling).toHaveTextContent(i18n.t("validation.fuelTypeRequired"));
  });
});
