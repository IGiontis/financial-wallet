import { beforeAll, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEventBase from "@testing-library/user-event";
import i18n from "../../../i18n";
import { PlanRowSheet, type RowDate } from "./PlanRowSheet";
import type { PlanRow } from "../plannerUtils";
import { dateFormat, formatDayShort } from "../../../shared/utils/dates";

// A row of «Your numbers», opened: what it comes to, what it is made of, and each day it lands on.

const userEvent = userEventBase.setup({ delay: null });
const euro = (n: number) => `€${n.toFixed(2)}`;
const POWER: PlanRow = { id: "power", source: "bill", label: "Power", total: -195.3, occurrences: 3, enabled: true };
const month = (i: number, amount = -65.1, over: Partial<RowDate> = {}): RowDate => ({ date: new Date(2026, 9 + i, 5), amount, ...over });

beforeAll(async () => {
  await i18n.changeLanguage("en");
});

function open(row: PlanRow = POWER, over: Partial<Parameters<typeof PlanRowSheet>[0]> = {}) {
  const said = { onToggle: vi.fn(), onClose: vi.fn() };
  render(
    <PlanRowSheet
      row={row}
      facts={[["Over the window (3 mo.)", "not printed twice"], ["A month", "€65.10"], ["Times", "3"]]}
      dates={[]}
      formatCurrency={euro}
      dateFmt={dateFormat("dayShort", "en")}
      {...said}
      {...over}
    />,
  );
  return said;
}
const hero = () => screen.getByText("Over the window (3 mo.)").nextElementSibling!.textContent;
const days = () => within(screen.getByRole("list")).getAllByRole("listitem").map((li) => li.textContent);

describe("a row that counts", () => {
  it("says what it comes to, from where, and the figures behind it", () => {
    open(POWER, { group: "Bills" });
    expect(hero()).toBe("−€195.30");
    expect(screen.getByText("Counted")).toBeInTheDocument();
    expect(screen.getByText("Bills")).toBeInTheDocument();
    expect(screen.getByText("A month").nextElementSibling).toHaveTextContent("€65.10");
    expect(screen.getByText("Times").nextElementSibling).toHaveTextContent("3");
    expect(screen.queryByText("not printed twice")).not.toBeInTheDocument();
  });

  it("lists every day it lands on, adding up to its figure", () => {
    open(POWER, { dates: [month(0), month(1), month(2)] });
    expect(screen.getByText("When · 3 times")).toBeInTheDocument();
    expect(days()).toEqual([0, 1, 2].map((i) => `${formatDayShort(new Date(2026, 9 + i, 5), "en")}−€65.10`));
    const sum = days().reduce((total, text) => total - Number(text!.match(/€([\d.]+)/)![1]), 0);
    expect(Math.round(sum * 100) / 100).toBe(-195.3);
  });

  it("two parts on one day are two lines, and one whose day has gone says so", () => {
    open(POWER, { dates: [month(0, -65.1, { late: true }), month(0)] });
    const day = formatDayShort(new Date(2026, 9, 5), "en");
    expect(days()).toEqual([`${day}late−€65.10`, `${day}−€65.10`]);
  });

  it("eight days at most, then how many more", () => {
    open(POWER, { dates: Array.from({ length: 12 }, (_, i) => month(i)) });
    expect(days()).toHaveLength(8);
    expect(screen.getByText("When · 12 times")).toBeInTheDocument();
    expect(screen.getByText("and 4 more")).toBeInTheDocument();
  });

  it("exactly eight leaves nothing more to say, and none has no list", () => {
    const { unmount } = render(<PlanRowSheet row={POWER} facts={[["x", ""]]} dates={Array.from({ length: 8 }, (_, i) => month(i))} formatCurrency={euro} dateFmt={dateFormat("dayShort", "en")} onToggle={vi.fn()} onClose={vi.fn()} />);
    expect(days()).toHaveLength(8);
    expect(screen.queryByText(/^and \d+ more$/)).not.toBeInTheDocument();
    unmount();
    open();
    expect(screen.queryByText(/^When/)).not.toBeInTheDocument();
  });

  it("its share of its own side, in or out", () => {
    open(POWER, { share: 7.08 });
    expect(screen.getByText("7% of what goes out in this stretch")).toBeInTheDocument();
  });

  it("money in is a plus and a share of what comes in", () => {
    open({ id: "tips", source: "income", label: "Tips", total: 120, enabled: true }, { share: 40, dates: [month(0, 60), month(1, 60)] });
    expect(hero()).toBe("+€120.00");
    expect(screen.getByText("40% of what comes in in this stretch")).toBeInTheDocument();
    expect(days()[0]).toMatch(/\+€60\.00$/);
  });

  it.each<[string, PlanRow]>([
    ["an income", { id: "a", source: "income", label: "Tips", total: 0, enabled: true }],
    ["extra pay", { id: "b", source: "oneoff", label: "Bonus", total: 0, enabled: true }],
    ["money owed back", { id: "c", source: "debt", kind: "income", label: "Nikos", total: 0, enabled: true }],
  ])("%s with nothing in this stretch is still money in", (_, row) => {
    open(row, { share: 0 });
    expect(hero()).toBe("€0.00");
    expect(screen.getByText("0% of what comes in in this stretch")).toBeInTheDocument();
  });
});

describe("in the plan, or out of it", () => {
  it("counted: the button takes it out", async () => {
    const { onToggle } = open();
    await userEvent.click(screen.getByRole("button", { name: "Take it out of the plan" }));
    expect(onToggle).toHaveBeenCalledTimes(1);
  });

  it("taken out: no figure, no share, and the button puts it back", async () => {
    const { onToggle } = open({ ...POWER, total: 0, enabled: false }, { share: 7 });
    expect(hero()).toBe("not in the plan");
    expect(screen.getByText("Not counted")).toBeInTheDocument();
    expect(screen.queryByText(/of what goes out/)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Put it in the plan" }));
    expect(onToggle).toHaveBeenCalledTimes(1);
  });

  it("closes", async () => {
    const { onClose, onToggle } = open();
    await userEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onToggle).not.toHaveBeenCalled();
  });
});
