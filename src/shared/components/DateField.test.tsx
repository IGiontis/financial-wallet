import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { useState } from "react";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18n from "../../i18n";
import { DateField, MonthPicker } from "./DateField";

// Today is Wednesday 16 December 2026 throughout.
const TODAY = new Date(2026, 11, 16, 10);

type Props = Partial<React.ComponentProps<typeof DateField>>;
function Field({ value: initial = "", onChange, ...rest }: Props) {
  const [value, setValue] = useState(initial);
  return (
    <>
      <label htmlFor="when">Date</label>
      <DateField
        id="when"
        value={value}
        onChange={(v) => {
          setValue(v);
          onChange?.(v);
        }}
        {...rest}
      />
      <output>{value}</output>
    </>
  );
}

const field = () => screen.getByLabelText("Date");
const calendar = () => within(document.querySelector<HTMLElement>(".react-datepicker")!);
/** A day of the month on show; the days of its neighbours are left out. */
const day = (n: number) => calendar().getAllByRole("gridcell").find((c) => c.textContent === String(n) && !c.className.includes("outside-month"))!;
const greyed = (cell: HTMLElement) => cell.getAttribute("aria-disabled") === "true";

beforeAll(() => {
  window.matchMedia ??= ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
});
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: TODAY });
  await i18n.changeLanguage("en");
});
afterEach(() => vi.useRealTimers());

describe("DateField", () => {
  it("empty shows its placeholder; a day reads in words, in the reader's language", async () => {
    const { unmount } = render(<Field placeholder="Pick a day" />);
    expect(field()).toHaveTextContent("Pick a day");
    unmount();
    const english = render(<Field value="2026-09-06" />);
    expect(field()).toHaveTextContent(/^6 Sep 2026$/);
    english.unmount();
    await i18n.changeLanguage("el");
    render(<Field value="2026-09-06" />);
    expect(field()).toHaveTextContent(/^6 Σεπ 2026$/);
  });

  it("the whole field opens the calendar, and the day tapped is the day stored", async () => {
    const onChange = vi.fn();
    render(<Field value="2026-12-10" onChange={onChange} />);
    await userEvent.click(field());
    await userEvent.click(day(1));
    expect(onChange).toHaveBeenCalledExactlyOnceWith("2026-12-01");
    expect(field()).toHaveTextContent(/^1 Dec 2026$/);
    expect(document.querySelector(".react-datepicker")).toBeNull();
  });

  it("a planned date may be in the future", async () => {
    render(<Field value="2026-12-10" />);
    await userEvent.click(field());
    await userEvent.click(day(31));
    expect(screen.getByRole("status")).toHaveTextContent("2026-12-31");
  });

  it("something that happened: today can be tapped, tomorrow is grey and does nothing", async () => {
    const onChange = vi.fn();
    render(<Field value="2026-12-10" happened onChange={onChange} />);
    await userEvent.click(field());
    expect(greyed(day(17))).toBe(true);
    expect(greyed(day(31))).toBe(true);
    expect(greyed(day(16))).toBe(false);
    expect(greyed(day(1))).toBe(false);
    await userEvent.click(day(17));
    expect(onChange).not.toHaveBeenCalled();
    await userEvent.click(day(16));
    expect(onChange).toHaveBeenCalledExactlyOnceWith("2026-12-16");
  });

  it("something that happened, with a latest day of its own: the earlier of the two holds", async () => {
    const { unmount } = render(<Field value="2026-12-10" happened maxDate={new Date(2026, 11, 12)} />);
    await userEvent.click(field());
    expect(greyed(day(12))).toBe(false);
    expect(greyed(day(13))).toBe(true);
    unmount();
    render(<Field value="2026-12-10" happened maxDate={new Date(2026, 11, 25)} />);
    await userEvent.click(field());
    expect(greyed(day(16))).toBe(false);
    expect(greyed(day(17))).toBe(true);
  });

  it("a stored future day of something that happened still shows as it is", () => {
    render(<Field value="2027-02-03" happened />);
    expect(field()).toHaveTextContent(/^3 Feb 2027$/);
  });

  it("the days before the earliest one are grey", async () => {
    render(<Field value="2026-12-10" minDate={new Date(2026, 11, 5)} />);
    await userEvent.click(field());
    expect(greyed(day(4))).toBe(true);
    expect(greyed(day(5))).toBe(false);
  });

  it("only a field that may be empty has a way to empty it", async () => {
    const { unmount } = render(<Field value="2026-12-10" />);
    expect(screen.getAllByRole("button")).toHaveLength(1);
    unmount();
    const onChange = vi.fn();
    render(<Field value="2026-12-10" clearable onChange={onChange} />);
    await userEvent.click(screen.getAllByRole("button").find((b) => b !== field())!);
    expect(onChange).toHaveBeenCalledExactlyOnceWith("");
  });

  it("a month field offers the twelve months and stores the month alone", async () => {
    render(<Field value="2026-04" month />);
    expect(field()).toHaveTextContent("Apr 2026");
    await userEvent.click(field());
    await userEvent.click(calendar().getByText("Nov"));
    expect(screen.getByRole("status")).toHaveTextContent(/^2026-11$/);
  });

  it("the grid of months says them as every date does, in Greek too", async () => {
    await i18n.changeLanguage("el");
    render(<Field value="2026-06" month />);
    expect(field()).toHaveTextContent(/^Ιουν 2026$/);
    await userEvent.click(field());
    for (const name of ["Μαρ", "Μαΐ", "Ιουν", "Ιουλ", "Αυγ", "Σεπ", "Νοε"]) expect(calendar().getByText(name)).toBeInTheDocument();
  });

  it("wrong or disabled, it says so and a disabled one does not open", async () => {
    render(<Field value="2026-12-10" invalid disabled />);
    expect(field()).toHaveClass("is-invalid");
    expect(field()).toBeDisabled();
    await userEvent.click(field());
    expect(document.querySelector(".react-datepicker")).toBeNull();
  });
});

describe("MonthPicker", () => {
  it("opens the months from its own caption and gives back the first of the one tapped", async () => {
    const onChange = vi.fn();
    render(<MonthPicker value={new Date(2026, 9, 14)} onChange={onChange} caption="October 2026" label="Change month" maxDate={new Date(2026, 10, 30)} />);
    await userEvent.click(screen.getByRole("button", { name: "Change month" }));
    await userEvent.click(calendar().getByText("Dec"));
    expect(onChange).not.toHaveBeenCalled();
    await userEvent.click(calendar().getByText("Mar"));
    expect(onChange).toHaveBeenCalledExactlyOnceWith(new Date(2026, 2, 1));
  });
});
