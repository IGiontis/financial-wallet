import { describe, it, expect, vi, beforeAll } from "vitest";
import { render, screen } from "@testing-library/react";
import userEventBase from "@testing-library/user-event";
import i18n from "../../i18n";
import CategoryModal from "./CategoryModal";
import { expectNoErrors } from "../../test/noEarlyErrors";
import type { Category } from "../../shared/types/IndexTypes";
import type { ComponentProps } from "react";

// Making or renaming a category: a name not there already, in either
// language, what it is used for, and one icon.

const userEvent = userEventBase.setup({ delay: null });
const cat = (id: string, name: string, type: "income" | "expense", icon = "🎲", isDefault = false): Category => ({ id, name, type, icon, isDefault, userId: isDefault ? null : "u", createdAt: new Date(), updatedAt: new Date() });
const RENT = cat("rent", "Rent", "expense", "🏠", true);
const BETTING = cat("bet", "Betting", "expense");
const EXISTING = [RENT, BETTING];

function open(props: Partial<ComponentProps<typeof CategoryModal>> = {}) {
  const said = { onClose: vi.fn(), onSubmit: vi.fn(), onUseExisting: vi.fn() };
  render(<CategoryModal existing={EXISTING} scope="expense" isSaving={false} {...said} {...props} />);
  return said;
}
const name = () => screen.getByPlaceholderText("e.g. Car instalments");
const icon = () => screen.getByRole("textbox", { name: "Icon" });
const press = (label: string | RegExp) => userEvent.click(screen.getByRole("button", { name: label }));
const type = async (field: HTMLElement, words: string) => {
  await userEvent.clear(field);
  await userEvent.type(field, words);
};

beforeAll(async () => {
  await i18n.changeLanguage("en");
});

describe("a new category", () => {
  it("opens empty, on the side being recorded, with nothing in red", () => {
    open({ scope: "income" });
    expect(name()).toHaveValue("");
    expect(screen.getByRole("button", { name: "Income" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Expense" })).toHaveAttribute("aria-pressed", "false");
    expectNoErrors();
  });

  it("is made with its name tidied, what it is for and its icon", async () => {
    const { onSubmit } = open();
    await type(name(), "  Car   instalments ");
    await press("Both");
    await press("🚗");
    expect(icon()).toHaveValue("🚗");
    await press("Create");
    expect(onSubmit).toHaveBeenCalledExactlyOnceWith({ name: "Car instalments", scope: "both", icon: "🚗" });
  });

  it.each([
    ["", "Give the category a name"],
    ["   ", "Give the category a name"],
    ["x", "A little longer, please"],
    ["a".repeat(41), "That name is too long"],
  ])("refuses the name «%s»", async (words, why) => {
    const { onSubmit } = open();
    if (words) await type(name(), words);
    await press("Create");
    expect(screen.getByText(why)).toBeInTheDocument();
    expect(name()).toBeInvalid();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("forty letters fit", async () => {
    const { onSubmit } = open();
    await type(name(), "a".repeat(40));
    await press("Create");
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });
});

describe("one that is there already", () => {
  it.each(["rent", "Ενοίκιο", "ΕΝΟΙΚΙΟ"])("«%s» is Rent: said while typing, refused, and offered instead", async (words) => {
    const { onSubmit, onUseExisting } = open();
    await type(name(), words);
    expect(screen.getByRole("alert")).toHaveTextContent("You already have this one — it is listed as 🏠 Rent.");
    await press("Create");
    expect(onSubmit).not.toHaveBeenCalled();
    await press("Use: 🏠 Rent");
    expect(onUseExisting).toHaveBeenCalledExactlyOnceWith(RENT, "Rent");
  });

  it("the same name on the other side is another category — until it is wanted for both", async () => {
    const { onSubmit } = open({ scope: "income" });
    await type(name(), "Rent");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    await press("Both");
    expect(screen.getByRole("alert")).toBeInTheDocument();
    await press("Create");
    expect(onSubmit).not.toHaveBeenCalled();
    await press("Income");
    await press("Create");
    expect(onSubmit).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ name: "Rent", scope: "income" }));
  });

  it("a letter off is only a suggestion", async () => {
    const { onSubmit, onUseExisting } = open();
    await type(name(), "Beting");
    expect(screen.getByTestId("name-similar")).toHaveTextContent("Did you mean “🎲 Betting”?");
    await press("Use: 🎲 Betting");
    expect(onUseExisting).toHaveBeenCalledExactlyOnceWith(BETTING, "Betting");
    await press("Create");
    expect(onSubmit).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ name: "Beting" }));
  });

  it("where there is nowhere to use it, it is said without the button", async () => {
    open({ onUseExisting: undefined });
    await type(name(), "Rent");
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Use:/ })).not.toBeInTheDocument();
  });
});

describe("the icon", () => {
  it("a letter is refused, with why; an emoji typed is taken", async () => {
    const { onSubmit } = open();
    await type(name(), "Dentist");
    await userEvent.clear(icon());
    await userEvent.type(icon(), "a");
    await userEvent.tab();
    expect(screen.getByText(/Just one icon/)).toBeInTheDocument();
    await press("Create");
    expect(onSubmit).not.toHaveBeenCalled();
    await userEvent.clear(icon());
    await userEvent.click(icon());
    await userEvent.paste("🦷🪥");
    expect(icon()).toHaveValue("🦷");
    await press("Create");
    expect(onSubmit).toHaveBeenCalledExactlyOnceWith({ name: "Dentist", scope: "expense", icon: "🦷" });
  });
});

describe("changing one", () => {
  const EDIT = { name: "Betting", icon: "🎲", scope: "expense" as const, members: [BETTING] };

  it("opens as it is with nothing to save, its own name no duplicate", async () => {
    const { onSubmit } = open({ category: EDIT });
    expect(name()).toHaveValue("Betting");
    expect(icon()).toHaveValue("🎲");
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
    expect(screen.getByText("Nothing has changed")).toBeInTheDocument();
    // A space more is no change.
    await userEvent.type(name(), " {Enter}");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("widens to Both, never turns to the other side", async () => {
    const { onSubmit } = open({ category: EDIT });
    expect(screen.getByRole("button", { name: "Income" })).toBeDisabled();
    await press("Both");
    await press("Save");
    expect(onSubmit).toHaveBeenCalledExactlyOnceWith({ name: "Betting", scope: "both", icon: "🎲" });
  });

  it("one on both sides stays on both", () => {
    open({ category: { ...EDIT, scope: "both" } });
    expect(screen.getByRole("button", { name: "Income" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Expense" })).toBeDisabled();
    expect(screen.getByText("A Both category stays on both sides.")).toBeInTheDocument();
  });

  it("cannot take another's name", async () => {
    const { onSubmit } = open({ category: EDIT });
    await type(name(), "Rent");
    await press("Save");
    expect(screen.getByRole("alert")).toHaveTextContent("🏠 Rent");
    expect(onSubmit).not.toHaveBeenCalled();
  });
});

it("a ready one changes its name and icon only: nothing asks what it is used for", async () => {
  const { onSubmit } = open({ category: { name: "Rent", icon: "🏠", scope: "expense", members: [RENT] } });
  expect(screen.queryByText("Used for")).not.toBeInTheDocument();
  expect(screen.getByText(/Changes only for you/)).toBeInTheDocument();
  await type(name(), "Home");
  await press("Save");
  expect(onSubmit).toHaveBeenCalledExactlyOnceWith({ name: "Home", scope: "expense", icon: "🏠" });
});

it("while it saves nothing can be pressed or closed", async () => {
  const { onClose, onSubmit } = open({ isSaving: true, category: { name: "Bets", icon: "🎲", scope: "expense", members: [BETTING] } });
  await type(name(), "Wagers{Enter}");
  expect(screen.getByRole("button", { name: "Saving..." })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();
  expect(screen.queryByRole("button", { name: "Close" })).not.toBeInTheDocument();
  await userEvent.keyboard("{Escape}");
  expect(onClose).not.toHaveBeenCalled();
  expect(onSubmit).not.toHaveBeenCalled();
});

it("Cancel makes nothing", async () => {
  const { onClose, onSubmit } = open();
  await type(name(), "Dentist");
  await press("Cancel");
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(onSubmit).not.toHaveBeenCalled();
});
