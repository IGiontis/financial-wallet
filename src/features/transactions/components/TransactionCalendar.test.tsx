import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18n from "../../../i18n";
import { MobileCalendar } from "./TransactionCalendar";

// R67: the phone's date filter reads the app's one day (`useToday`). Left open
// overnight into a new month, «›» could not reach it and «This month» still
// meant the old one.

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  await i18n.changeLanguage("en");
});
afterAll(() => vi.useRealTimers());

describe("the phone's date filter left open overnight", () => {
  it("reaches the new month with › and «This month» means it", async () => {
    vi.setSystemTime(new Date(2026, 9, 31, 23)); // 31 October, late
    const onRangeChange = vi.fn();
    render(
      <MobileCalendar
        allTransactions={[]}
        fromDate={new Date(2026, 9, 1)}
        toDate={new Date(2026, 9, 31)}
        onFromChange={() => {}}
        onToChange={() => {}}
        onDaySelect={() => {}}
        onRangeChange={onRangeChange}
      />,
    );
    // October is this month, whole: nothing after it yet.
    expect(screen.getByRole("button", { name: "This month" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Next month" })).toBeDisabled();

    act(() => {
      vi.setSystemTime(new Date(2026, 10, 1, 8)); // 1 November, the next morning
      document.dispatchEvent(new Event("visibilitychange"));
    });
    // October is last month now.
    expect(screen.getByRole("button", { name: "Last month" })).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(screen.getByRole("button", { name: "Next month" }));
    expect(onRangeChange).toHaveBeenLastCalledWith({ from: new Date(2026, 10, 1), to: new Date(2026, 10, 1) });
    await userEvent.click(screen.getByRole("button", { name: "This month" }));
    expect(onRangeChange).toHaveBeenLastCalledWith({ from: new Date(2026, 10, 1), to: new Date(2026, 10, 1) });
  });
});
