import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

// Using a `SelectField` in tests the way a person does.

/** Opens the field and picks the option with these words. */
export async function pickFrom(field: HTMLElement, option: string | RegExp) {
  await userEvent.click(field);
  await userEvent.click(screen.getByRole("option", { name: option }));
}

/** What the field offers, in order; closed again after. */
export async function offered(field: HTMLElement): Promise<(string | null)[]> {
  await userEvent.click(field);
  const words = screen.getAllByRole("option").map((o) => o.textContent);
  await userEvent.click(field);
  return words;
}
