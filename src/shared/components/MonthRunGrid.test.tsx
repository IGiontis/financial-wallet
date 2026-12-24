import { beforeEach, describe, expect, it, vi } from "vitest";
import { useState } from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18n from "../../i18n";
import { MonthPicks, MonthRunGrid } from "./MonthRunGrid";

const NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** By its first letters: English writes «Sep» or «Sept», as the browser has it. */
const month = (name: string) => screen.getByRole("button", { name: new RegExp(`^${name}`) });
const lit = () => screen.getAllByRole("button", { pressed: true }).map((b) => b.textContent);

beforeEach(async () => {
  await i18n.changeLanguage("en");
});

function Run({ start, onChange, ...rest }: { start?: [number, number]; onChange?: (from: number, to: number) => void; single?: boolean; lastMonth?: number }) {
  const [run, setRun] = useState(start);
  return (
    <MonthRunGrid
      label="Months"
      from={run?.[0]}
      to={run?.[1]}
      hint={run ? `${run[0]}-${run[1]}` : "none"}
      pickEndHint="now the last one"
      onChange={(from, to) => {
        setRun([from, to]);
        onChange?.(from, to);
      }}
      {...rest}
    />
  );
}

describe("MonthRunGrid", () => {
  it("shows the twelve months, none lit until one is picked", () => {
    render(<Run />);
    expect(screen.getByRole("group", { name: "Months" })).toBeInTheDocument();
    expect(screen.getAllByRole("button").map((b) => b.textContent!.slice(0, 3))).toEqual(NAMES);
    expect(screen.queryAllByRole("button", { pressed: true })).toEqual([]);
  });

  it("two taps make a run, the months between light up, and it says when it waits for the second", async () => {
    render(<Run />);
    await userEvent.click(month("Mar"));
    expect(lit()).toEqual(["Mar"]);
    expect(screen.getByText(/now the last one/)).toBeInTheDocument();
    await userEvent.click(month("Jun"));
    expect(lit()).toEqual(["Mar", "Apr", "May", "Jun"]);
    expect(screen.queryByText(/now the last one/)).toBeNull();
  });

  it("the later month tapped first gives the same run", async () => {
    const onChange = vi.fn();
    render(<Run onChange={onChange} />);
    await userEvent.click(month("Jun"));
    await userEvent.click(month("Mar"));
    expect(onChange).toHaveBeenLastCalledWith(2, 5);
  });

  it("the same month twice is a run of one, and a third tap starts over", async () => {
    const onChange = vi.fn();
    render(<Run onChange={onChange} />);
    await userEvent.click(month("Mar"));
    await userEvent.click(month("Mar"));
    expect(onChange).toHaveBeenLastCalledWith(2, 2);
    await userEvent.click(month("Oct"));
    expect(lit()).toEqual(["Oct"]);
  });

  it("a stored run over the new year lights both its ends", () => {
    render(<Run start={[10, 1]} />);
    expect(lit()).toEqual(["Jan", "Feb", "Nov", "Dec"]);
  });

  it("one month only: every tap is a whole answer", async () => {
    render(<Run single />);
    await userEvent.click(month("Mar"));
    await userEvent.click(month("Jun"));
    expect(lit()).toEqual(["Jun"]);
    expect(screen.queryByText(/now the last one/)).toBeNull();
  });

  it("the months that have not come cannot be tapped", async () => {
    const onChange = vi.fn();
    render(<Run lastMonth={8} onChange={onChange} />);
    expect(month("Sep")).toBeEnabled();
    expect(month("Oct")).toBeDisabled();
    await userEvent.click(month("Dec"));
    expect(onChange).not.toHaveBeenCalled();
  });

  it("the months are in the reader's language", async () => {
    await i18n.changeLanguage("el");
    render(<Run />);
    expect(screen.getAllByRole("button")[0]).toHaveTextContent(/^Ιαν/);
  });
});

describe("MonthPicks", () => {
  function Picks({ start = [], onChange }: { start?: number[]; onChange?: (m: number[]) => void }) {
    const [months, setMonths] = useState<number[]>(start);
    return (
      <MonthPicks
        label="Which months"
        months={months}
        onChange={(m) => {
          setMonths(m);
          onChange?.(m);
        }}
      />
    );
  }

  it("each tap turns a month on or off, whether they touch or not, kept in the year's order", async () => {
    const onChange = vi.fn();
    render(<Picks onChange={onChange} />);
    for (const name of ["Dec", "Jan", "Nov", "Apr"]) await userEvent.click(month(name));
    expect(onChange).toHaveBeenLastCalledWith([0, 3, 10, 11]);
    expect(lit()).toEqual(["Jan", "Apr", "Nov", "Dec"]);
    await userEvent.click(month("Nov"));
    expect(onChange).toHaveBeenLastCalledWith([0, 3, 11]);
  });

  it("the last one can be turned off, and the stored list is not changed in place", async () => {
    const stored = [5];
    const onChange = vi.fn();
    render(<Picks start={stored} onChange={onChange} />);
    await userEvent.click(month("Jun"));
    expect(onChange).toHaveBeenLastCalledWith([]);
    expect(stored).toEqual([5]);
  });
});
