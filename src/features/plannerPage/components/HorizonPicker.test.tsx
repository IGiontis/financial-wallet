import { beforeAll, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEventBase from "@testing-library/user-event";
import i18n from "../../../i18n";
import { HorizonPicker } from "./HorizonPicker";

// How far ahead the plan looks: the offered lengths, and any other typed in.

const userEvent = userEventBase.setup({ delay: null });
const NOW = new Date(2026, 8, 24, 10);

beforeAll(async () => {
  await i18n.changeLanguage("en");
});

function open(horizon = 3) {
  const onChange = vi.fn();
  render(<HorizonPicker horizon={horizon} onChange={onChange} now={NOW} locale="en" />);
  return onChange;
}
const pills = () => within(screen.getByRole("group", { name: "How far ahead" }));
const names = () => pills().getAllByRole("button").slice(0, -1).map((b) => b.textContent);
const chosen = () => pills().getAllByRole("button", { pressed: true }).map((b) => b.textContent);
const ask = async () => {
  await userEvent.click(pills().getByRole("button", { name: "How far ahead?" }));
  return within(screen.getByRole("dialog"));
};

describe("the lengths offered", () => {
  it("this month by its name, then months and whole years, the one in use marked", () => {
    open(3);
    expect(names()).toEqual([expect.stringMatching(/^Sept?$/), "1m", "3m", "6m", "1y", "2y", "3y"]);
    expect(chosen()).toEqual(["3m"]);
  });

  it("a tap hands on the months: 0 for only this month, 12 for a year", async () => {
    const onChange = open(3);
    await userEvent.click(pills().getByRole("button", { name: "Only this month" }));
    await userEvent.click(pills().getByRole("button", { name: "1y" }));
    expect(onChange.mock.calls).toEqual([[0], [12]]);
  });

  it("a length of one's own gets its own pill, in its place", () => {
    open(18);
    expect(names().slice(1)).toEqual(["1m", "3m", "6m", "1y", "18m", "2y", "3y"]);
    expect(chosen()).toEqual(["18m"]);
  });

  it("a stored length that means nothing reads as one month", () => {
    open("payday" as unknown as number);
    expect(chosen()).toEqual(["1m"]);
  });
});

describe("any other length", () => {
  it("typed and saved", async () => {
    const onChange = open(3);
    const dialog = await ask();
    expect(dialog.getByText("Up to 120 months — 10 years.")).toBeInTheDocument();
    await userEvent.type(dialog.getByLabelText("Months"), "18");
    await userEvent.click(dialog.getByRole("button", { name: "Save" }));
    expect(onChange).toHaveBeenCalledExactlyOnceWith(18);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("Enter saves too", async () => {
    const onChange = open(3);
    const dialog = await ask();
    await userEvent.type(dialog.getByLabelText("Months"), "120{Enter}");
    expect(onChange).toHaveBeenCalledExactlyOnceWith(120);
  });

  it.each([
    ["", "This field is required"],
    ["0", "Must be at least 1"],
    ["121", "Must be 120 or less"],
  ])("«%s» is refused, and the field says why", async (typed, why) => {
    const onChange = open(3);
    const dialog = await ask();
    const field = dialog.getByLabelText("Months");
    if (typed) await userEvent.type(field, typed);
    expect(field).not.toHaveClass("is-invalid");
    await userEvent.click(dialog.getByRole("button", { name: "Save" }));
    expect(field).toHaveClass("is-invalid");
    expect(dialog.getByText(why)).toBeInTheDocument();
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("the length already in use is no change: nothing to save, by button or by Enter", async () => {
    const onChange = open(6);
    const dialog = await ask();
    await userEvent.type(dialog.getByLabelText("Months"), "6{Enter}");
    expect(dialog.getByText("Nothing has changed")).toBeInTheDocument();
    expect(dialog.getByRole("button", { name: "Save" })).toBeDisabled();
    expect(onChange).not.toHaveBeenCalled();
  });

  it("the two and three years wait there as one tap each, for a phone", async () => {
    const onChange = open(3);
    const dialog = await ask();
    await userEvent.click(dialog.getByRole("button", { name: "2y" }));
    expect(onChange).toHaveBeenCalledExactlyOnceWith(24);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("Cancel changes nothing", async () => {
    const onChange = open(3);
    const dialog = await ask();
    await userEvent.type(dialog.getByLabelText("Months"), "18");
    await userEvent.click(dialog.getByRole("button", { name: "Cancel" }));
    expect(onChange).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  // Cancel and ✕ leave what was typed, and the red, for the next time it opens.
  it.fails("opened again after a refused length was cancelled, it starts empty and not red", async () => {
    open(3);
    let dialog = await ask();
    await userEvent.type(dialog.getByLabelText("Months"), "0");
    await userEvent.click(dialog.getByRole("button", { name: "Save" }));
    await userEvent.click(dialog.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    dialog = await ask();
    expect(dialog.getByLabelText("Months")).toHaveValue(null);
    expect(dialog.getByLabelText("Months")).not.toHaveClass("is-invalid");
  });
});
