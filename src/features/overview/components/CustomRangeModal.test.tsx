import { describe, it, expect, vi, beforeAll, beforeEach, afterAll } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18n from "../../../i18n";
import type { CustomRange } from "../overviewUtils";
import { CustomRangeModal } from "./CustomRangeModal";

// From a month to a month: never backwards, never past this month, and only on «Apply».

const range = (fromMonth: number, fromYear: number, toMonth: number, toYear: number): CustomRange => ({ fromMonth, fromYear, toMonth, toYear });
// March to June 2026, seen on 15 September 2026; the records begin in 2024.
const START = range(2, 2026, 5, 2026);

const onApply = vi.fn();
const onClose = vi.fn();
const modal = (props: Partial<Parameters<typeof CustomRangeModal>[0]> = {}) => <CustomRangeModal isOpen onClose={onClose} onApply={onApply} initialRange={START} minYear={2024} {...props} />;
const side = (label: "From" | "To") => within(screen.getByText(label).parentElement!);
const pick = (label: "From" | "To", month: string) => userEvent.click(side(label).getByRole("button", { name: month }));
const turn = (label: "From" | "To", way: "Previous year" | "Next year") => userEvent.click(side(label).getByRole("button", { name: way }));
const apply = async () => {
  await userEvent.click(screen.getByRole("button", { name: "Apply" }));
  return onApply.mock.calls.at(-1)?.[0];
};

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 8, 15));
  await i18n.changeLanguage("en");
});
afterAll(() => vi.useRealTimers());
beforeEach(() => {
  onApply.mockClear();
  onClose.mockClear();
});

describe("choosing", () => {
  it("opens on what is on screen and says how many months that is, both ends counted", () => {
    render(modal());
    expect(screen.getByText("Mar 2026")).toBeInTheDocument();
    expect(screen.getByText("Jun 2026")).toBeInTheDocument();
    expect(screen.getByText("(4 months)")).toBeInTheDocument();
  });

  it("over the turn of a year", async () => {
    render(modal());
    await turn("From", "Previous year");
    await pick("From", "Nov");
    // November, December and six more.
    expect(screen.getByText("(8 months)")).toBeInTheDocument();
    expect(await apply()).toEqual(range(10, 2025, 5, 2026));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("one month is one month, not a range", async () => {
    render(modal());
    await pick("To", "Mar");
    expect(screen.getAllByText("Mar 2026")).toHaveLength(1);
    expect(screen.queryByText(/months?\)/)).toBeNull();
    expect(await apply()).toEqual(range(2, 2026, 2, 2026));
  });
});

describe("the two ends never cross", () => {
  it("a start past the end takes the end along", async () => {
    render(modal());
    await pick("From", "Aug");
    expect(await apply()).toEqual(range(7, 2026, 7, 2026));
  });

  it("an end before the start takes the start along", async () => {
    render(modal());
    await turn("To", "Previous year");
    expect(await apply()).toEqual(range(5, 2025, 5, 2025));
  });
});

describe("how far it goes", () => {
  it("not past this month", async () => {
    render(modal());
    expect(side("To").getByRole("button", { name: "Sep" })).toBeEnabled();
    expect(side("To").getByRole("button", { name: "Oct" })).toBeDisabled();
    expect(side("To").getByRole("button", { name: "Next year" })).toBeDisabled();
  });

  it("from last December forward a year: this month, the last there is", async () => {
    render(modal({ initialRange: range(0, 2025, 11, 2025) }));
    expect(side("To").getByRole("button", { name: "Dec" })).toBeEnabled();
    await turn("To", "Next year");
    expect(await apply()).toEqual(range(0, 2025, 8, 2026));
  });

  it("not before the first year on record", async () => {
    render(modal({ initialRange: range(0, 2024, 5, 2026) }));
    expect(side("From").getByRole("button", { name: "Previous year" })).toBeDisabled();
    expect(side("To").getByRole("button", { name: "Previous year" })).toBeEnabled();
  });
});

it("cancelled, it applies nothing and opens again on what is on screen", async () => {
  const { rerender } = render(modal());
  await pick("From", "Jan");
  await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(onApply).not.toHaveBeenCalled();
  rerender(modal({ isOpen: false }));
  rerender(modal());
  expect(await apply()).toEqual(START);
});
