import { describe, it, expect, vi, beforeAll } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18n from "../../../i18n";
import { checkChanges, checkText } from "../../../test/formCheck";
import EntryEditor, { type EntryDraft } from "./EntryEditor";
import type { Category } from "../../../shared/types/IndexTypes";
import { markedLabels } from "../../../test/requiredMarks";

// The stored figure must be exactly what the check step said, an existing figure must open on the cadence it is, and
// what one cadence needed must not linger once another is picked.

// The app's calendar is a button that opens a picker; a plain box stands in for
// it here, so a month or a day can be typed.
vi.mock("../../../shared/components/DateField", () => ({
  // `data-min` shows the earliest it offers, so a test can see «not before the first».
  DateField: ({ id, value, onChange, placeholder, minDate }: { id?: string; value: string; onChange: (v: string) => void; placeholder?: string; minDate?: Date }) => (
    <input id={id} aria-label={id ? undefined : placeholder} value={value} data-min={minDate ? `${minDate.getFullYear()}-${String(minDate.getMonth() + 1).padStart(2, "0")}` : undefined} onChange={(e) => onChange(e.target.value)} />
  ),
}));

// The amount field (`MoneyInput`) names the currency it is typed in — the base one.
vi.mock("../../../shared/hooks/useCurrencyConverter", () => ({ useCurrencyConverter: () => ({ baseCurrency: "EUR", displayCurrency: "EUR" }) }));

const fmt = (n: number) => `€${n.toFixed(2)}`;
const onSave = vi.fn();
const onDelete = vi.fn();
const NOW = new Date(2026, 10, 2, 10);

const setup = (mode: "line" | "oneoff", draft: EntryDraft, withDelete = false) => {
  onSave.mockReset();
  onDelete.mockReset();
  return render(<EntryEditor mode={mode} draft={draft} formatCurrency={fmt} onSave={onSave} onClose={() => {}} onDelete={withDelete ? onDelete : undefined} now={NOW} />);
};
const next = () => userEvent.click(screen.getByRole("button", { name: /Next/ }));
const review = () => screen.getByRole("dialog");
const cadence = (name: RegExp) => screen.getByRole("radio", { name });
const save = () => userEvent.click(screen.getByRole("button", { name: "Save" }));

beforeAll(async () => {
  window.matchMedia = ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false })) as unknown as typeof window.matchMedia;
  await i18n.changeLanguage("en");
});

/** Opens the `SelectField` named `label` and picks one of its options. */
const pick = async (label: string, option: string) => {
  await userEvent.click(screen.getByLabelText(label));
  await userEvent.click(screen.getByRole("option", { name: option }));
};
/** What a `SelectField`'s list offers, opened and closed again. */
const offered = async (label: string) => {
  await userEvent.click(screen.getByLabelText(label));
  const options = screen.getAllByRole("option").map((o) => o.textContent);
  await userEvent.keyboard("{Escape}");
  return options;
};

describe("an expense line", () => {
  it("asks how often first, and has no Save before the check", async () => {
    setup("line", { label: "Food", amount: "300" });

    expect(screen.getByRole("radiogroup", { name: "How often" })).toBeInTheDocument();
    // A new line starts on «every month», today's behaviour.
    expect(cadence(/^Every month/)).toHaveAttribute("aria-checked", "true");
    expect(screen.queryByLabelText(/^Amount/)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Save" })).not.toBeInTheDocument();
    await next();
    expect(screen.getByLabelText("Amount each month")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Save" })).not.toBeInTheDocument();
    await next();
    expect(screen.getByRole("button", { name: "Save" })).toBeInTheDocument();
  });

  it("will not leave the amount step without an amount", async () => {
    setup("line", { label: "Food", amount: "" });
    await next();
    await next();

    expect(screen.getByLabelText("Amount each month")).toBeInvalid();
    expect(screen.queryByRole("button", { name: "Save" })).not.toBeInTheDocument();
  });

  it("every month: says so, with the year's sum, and saves with no season at all", async () => {
    setup("line", { label: "Food", amount: "300" });
    await next();
    expect(screen.getByText("Every month: €300.00 — €3600.00 a year")).toBeInTheDocument();
    await next();

    expect(within(review()).getByText("Every month")).toBeInTheDocument();
    expect(checkText()).toContain("Food€300.00Amount each month");
    await save();

    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave.mock.calls[0][0]).toEqual({ label: "Food", amount: "300" });
  });

  it("labels the amount by the cadence", async () => {
    setup("line", { label: "Trip", amount: "" });
    await userEvent.click(cadence(/^One month every year/));
    await userEvent.click(screen.getByRole("button", { name: "Aug" }));
    await next();
    expect(screen.getByLabelText("Amount per year")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /Back/ }));
    await userEvent.click(cadence(/^One month(?! every)/));
    await next();
    expect(screen.getByLabelText("Amount")).toBeInTheDocument();
  });

  it("once: one month, stored as a season of that month alone", async () => {
    setup("line", { label: "Presents", amount: "400" });
    await userEvent.click(cadence(/^One month(?! every)/));
    await next();
    // Without a month there is nothing to charge: said at the step that asks it.
    expect(screen.getByText("Pick a month.")).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText("Which month?"), "2026-12");
    await next();
    expect(screen.getByText(/^Once, Dec 2026: €400.00/)).toBeInTheDocument();
    await next();
    await save();
    expect(onSave.mock.calls[0][0]).toEqual({ label: "Presents", amount: "400", from: "2026-12", to: "2026-12" });
  });

  it("every year: one month a year, tapped without a year, with its next times", async () => {
    setup("line", { label: "Holiday", amount: "900" });
    await userEvent.click(cadence(/^One month every year/));
    // Twelve months, no year: the year is the one it starts in.
    await userEvent.click(screen.getByRole("button", { name: "Aug" }));
    expect(screen.getByText("Every Aug")).toBeInTheDocument();
    await next();
    expect(screen.getByText("Once a year, Aug: €900.00")).toBeInTheDocument();
    // August 2026 is behind 2 November 2026: the next ones are the coming Augusts.
    expect(screen.getByText("Next: Aug 2027, Aug 2028, Aug 2029")).toBeInTheDocument();
    await next();
    await save();
    expect(onSave.mock.calls[0][0]).toEqual({ label: "Holiday", amount: "900", from: "2026-08", yearly: true });
  });

  it("asks «every year?» as two tiles, no switch, and saves the answer", async () => {
    setup("line", { id: "ski", label: "Skiing", amount: "200", from: "2026-12", to: "2027-03" }, true);
    expect(cadence(/^Some months/)).toHaveAttribute("aria-checked", "true");
    expect(screen.queryByRole("switch")).toBeNull();
    const group = screen.getByRole("radiogroup", { name: "Does it come back every year?" });
    expect(within(group).getByRole("radio", { name: /^No/ })).toBeChecked();
    await userEvent.click(within(group).getByRole("radio", { name: /^Yes/ }));
    expect(within(group).getByRole("radio", { name: /^Yes/ })).toBeChecked();
    await next();
    await next();
    await save();
    expect(onSave.mock.calls[0][0]).toMatchObject({ id: "ski", amount: "200", from: "2026-12", to: "2027-03", yearly: true });
  });

  it("starts a one-off's name empty and asks for one: no fallback name is filled in", async () => {
    setup("oneoff", { label: "", amount: "50", date: "2026-12-31" });
    await userEvent.click(cadence(/^Once/));
    await next();
    for (const input of document.querySelectorAll<HTMLInputElement>('input[type="text"], input:not([type])')) if (input.closest(".modal")) expect(input.value === "" || input.value === "50").toBe(true);
    const name = document.querySelector<HTMLInputElement>("#entry-name")!;
    // Not red on arrival; red once Next is pressed with it empty, and the step holds.
    expect(name).not.toHaveClass("is-invalid");
    await next();
    expect(name).toHaveClass("is-invalid");
    expect(screen.getByText(i18n.t("planner.wizard_nameNeeded"))).toBeInTheDocument();
    expect(document.querySelector("[aria-current=step]")?.textContent).toMatch(/2/);
    await userEvent.type(name, "  14ος   μισθός ");
    await next();
    await save();
    expect(onSave.mock.calls[0][0]).toMatchObject({ label: "14ος μισθός", amount: "50" });
  });

  it("keeps «every 6 months» as 6 months, and never snaps a pick back", async () => {
    setup("oneoff", { label: "Coupon", amount: "50", date: "2026-12-31" });
    await userEvent.click(cadence(/^Every few months/));
    for (const months of ["6", "11", "2"]) {
      await pick("Every", months);
      expect(screen.getByLabelText("Every").textContent).toBe(months);
      expect(screen.getByLabelText("Unit").textContent).toBe("months");
    }
    // 2 months to years: the nearest the list holds, 2 years — not 2 snapping to anything else.
    await pick("Unit", "years");
    expect(screen.getByLabelText("Every").textContent).toBe("2");
    // 2 years back to months: 24 months is past the months list, so its largest.
    await pick("Unit", "months");
    expect(screen.getByLabelText("Every").textContent).toBe("11");
    expect(cadence(/^Every few months/)).toHaveAttribute("aria-checked", "true");
  });

  it("asks «every few months» as a number and a unit from lists on one row, stored in months", async () => {
    setup("oneoff", { label: "Coupon", amount: "50", date: "2026-12-31" });
    await userEvent.click(cadence(/^Every few months/));
    expect(screen.getByLabelText("Every").parentElement).toBe(screen.getByLabelText("Unit").parentElement);
    // From 2: one month and one year are cadences of their own.
    expect(await offered("Every")).toEqual(["2", "3", "4", "5", "6", "7", "8", "9", "10", "11"]);
    await pick("Every", "6");
    // 6 months turned to years is the nearest whole years the list holds — not 6 years.
    await pick("Unit", "years");
    // A repeat reaches as far as the planner looks ahead (ten years), so the years list holds 2–10.
    expect(await offered("Every")).toEqual(["2", "3", "4", "5", "6", "7", "8", "9", "10"]);
    expect(screen.getByLabelText("Every").textContent).toBe("2");
    await pick("Every", "2");
    // No weeks here.
    expect(await offered("Unit")).toEqual(["months", "years"]);
    await next();
    await next();
    await save();
    expect(onSave.mock.calls[0][0]).toMatchObject({ label: "Coupon", every: 24 });
  });

  it("reads a season back as a sentence, and keeps it", async () => {
    setup("line", { id: "ski", label: "Skiing", amount: "200", from: "2026-12", to: "2027-04", yearly: true }, true);
    expect(cadence(/^Some months/)).toHaveAttribute("aria-checked", "true");
    await next();
    expect(screen.getByText("5 months a year, Dec — Apr: €200.00 a month — €1000.00 a year")).toBeInTheDocument();
    await next();

    expect(within(review()).getByText(/Dec – Apr · every year/)).toBeInTheDocument();
    // Read back and nothing changed: Save waits, with the hint («No change, no Save»).
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
    expect(screen.getByText("Nothing has changed")).toBeInTheDocument();

    // 200 → 250: the season is kept with the new amount.
    await userEvent.click(screen.getByRole("button", { name: /Back/ }));
    const amount = screen.getByLabelText(/^Amount/);
    await userEvent.clear(amount);
    await userEvent.type(amount, "250");
    await next();
    expect(checkChanges()).toEqual([["Amount each month", "€200.00", "€250.00"]]);
    await save();

    expect(onSave.mock.calls[0][0]).toMatchObject({ id: "ski", amount: "250", from: "2026-12", to: "2027-04", yearly: true });
  });

  it("No change, no Save: an edit's Save waits for a real change, and changing it back waits again", async () => {
    setup("line", { id: "food", label: "Food", amount: "300" }, true);
    await next();
    await next();
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();

    // A trailing space and 300 written as 300.00: the same figure, still no change.
    await userEvent.click(screen.getByRole("button", { name: /Back/ }));
    const amount = screen.getByLabelText(/^Amount/);
    await userEvent.clear(amount);
    await userEvent.type(amount, "300.00");
    await userEvent.type(document.querySelector<HTMLInputElement>("#entry-name")!, " ");
    await next();
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();

    // A real change enables it…
    await userEvent.click(screen.getByRole("button", { name: /Back/ }));
    await userEvent.clear(screen.getByLabelText(/^Amount/));
    await userEvent.type(screen.getByLabelText(/^Amount/), "320");
    await next();
    expect(screen.getByRole("button", { name: "Save" })).toBeEnabled();
    expect(screen.queryByText("Nothing has changed")).toBeNull();

    // …and back to 300 disables it again.
    await userEvent.click(screen.getByRole("button", { name: /Back/ }));
    await userEvent.clear(screen.getByLabelText(/^Amount/));
    await userEvent.type(screen.getByLabelText(/^Amount/), "300");
    await next();
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(onSave).not.toHaveBeenCalled();
  });

  it("drops the whole season once it is switched to every month", async () => {
    setup("line", { id: "ski", label: "Skiing", amount: "200", from: "2026-12", to: "2027-04", yearly: true, until: "2030-04" }, true);
    await userEvent.click(cadence(/^Every month/));
    await next();
    await next();
    await save();

    const saved = onSave.mock.calls[0][0];
    expect(saved).toEqual({ id: "ski", label: "Skiing", amount: "200" });
    expect(saved).not.toHaveProperty("from");
    expect(saved).not.toHaveProperty("yearly");
    expect(saved).not.toHaveProperty("until");
  });

  it("refuses a season that ends before it starts, at the step that asked it", async () => {
    setup("line", { id: "s", label: "Skiing", amount: "200", from: "2026-12", to: "2026-04" });

    expect(screen.getByText("The last month is before the first.")).toBeInTheDocument();
    await next();
    expect(screen.getByRole("radiogroup", { name: "How often" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Save" })).not.toBeInTheDocument();
  });

  it("offers delete as a row of the step it opens on, never in the footer", async () => {
    setup("line", { id: "a", label: "Food", amount: "300" }, true);
    expect(within(screen.getByRole("group", { name: "Actions" })).getByRole("button", { name: "Delete" })).toBeInTheDocument();
    expect(document.querySelector(".modal-footer")).not.toHaveTextContent("Delete");
    await next();
    expect(screen.queryByRole("button", { name: "Delete" })).toBeNull();
  });

  it("offers no «every few months» for a cost — that is a bill", () => {
    setup("line", { label: "Food", amount: "300" });
    expect(screen.queryByRole("radio", { name: /^Every few months/ })).not.toBeInTheDocument();
    expect(screen.getAllByRole("radio")).toHaveLength(4);
  });
});

describe("pay on a date", () => {
  const draft: EntryDraft = { label: "Bonus", amount: "1400", date: "2026-12-20" };

  it("is once unless another cadence is picked, and saves no repeat", async () => {
    setup("oneoff", draft);
    expect(cadence(/^Once/)).toHaveAttribute("aria-checked", "true");
    await next();
    await next();

    expect(within(review()).getAllByText("€1400.00").length).toBeGreaterThan(0);
    await save();

    const saved = onSave.mock.calls[0][0];
    expect(saved).toMatchObject({ label: "Bonus", amount: "1400", date: "2026-12-20" });
    expect(saved.every).toBeUndefined();
  });

  it("every few months: asks the gap, says the months of the year, and stores it", async () => {
    setup("oneoff", { label: "Coupon", amount: "120", date: "2026-03-15" });
    await userEvent.click(cadence(/^Every few months/));
    await pick("Every", "4");
    await next();
    expect(screen.getByText("3 times a year: Mar, Jul, Nov — €120.00 each")).toBeInTheDocument();
    // From 2 November 2026: this November's, then March and July of 2027.
    expect(screen.getByText(/^Next: .*2026, .*2027, .*2027$/)).toBeInTheDocument();
    await next();

    expect(within(review()).getByText(/Every 4 months · First one/)).toBeInTheDocument();
    await save();
    expect(onSave.mock.calls[0][0]).toMatchObject({ every: 4, date: "2026-03-15" });
  });

  it("opens a stored repeat on its cadence: 12 months is «every year», 1 is «every month»", () => {
    const { unmount } = setup("oneoff", { id: "y", ...draft, every: 12 });
    expect(cadence(/^Every year/)).toHaveAttribute("aria-checked", "true");
    unmount();
    setup("oneoff", { id: "m", ...draft, every: 1 });
    expect(cadence(/^Every month/)).toHaveAttribute("aria-checked", "true");
  });

  it("turning the repeat back to once takes the cadence and its end with it", async () => {
    setup("oneoff", { id: "c", ...draft, every: 3, until: "2027-12-20" });
    expect(cadence(/^Every few months/)).toHaveAttribute("aria-checked", "true");
    await userEvent.click(cadence(/^Once/));
    await next();
    await next();
    await save();

    const saved = onSave.mock.calls[0][0];
    expect(saved.every).toBeUndefined();
    expect(saved.until).toBeUndefined();
  });
});

// ── Item 97c: a new figure from «+» asks money in or out first ───────────────
describe("a new figure from the page's «+»", () => {
  const fresh = () => {
    onSave.mockReset();
    return render(<EntryEditor draft={{ label: "", amount: "" }} formatCurrency={fmt} onSave={onSave} onClose={() => {}} now={NOW} />);
  };
  // The rail is the group named «Step n of m»; each of its buttons reads its number and word.
  const steps = () => [...document.querySelectorAll("[aria-label^='Step '] > button")].map((b) => b.textContent);

  it("asks «Money in or money out?» as two tiles, nothing picked, no error until Next", async () => {
    fresh();
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByRole("radiogroup", { name: "Money in or money out?" })).toBeInTheDocument();
    const tiles = within(dialog).getAllByRole("radio");
    expect(tiles.map((r) => r.getAttribute("aria-checked"))).toEqual(["false", "false"]);
    expect(within(dialog).queryByText("Choose money in or money out.")).toBeNull();
    // Four steps now: the kind, then the three of that kind.
    expect(steps()).toEqual(["1Kind", "2When", "3What", "4Review"]);
    await next();
    expect(within(dialog).getByText("Choose money in or money out.")).toBeInTheDocument();
    expect(within(dialog).queryByRole("radiogroup", { name: "How often" })).toBeNull();
  });

  it("«Money out» goes on as a cost line, and is saved as one", async () => {
    fresh();
    await userEvent.click(screen.getByRole("radio", { name: /^Money out/ }));
    await next();
    expect(cadence(/^Every month/)).toHaveAttribute("aria-checked", "true");
    await next();
    await userEvent.type(screen.getByLabelText(/Name/), "Gym");
    await userEvent.type(screen.getByLabelText("Amount each month"), "40");
    await next();
    await save();
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ label: "Gym", amount: "40" }), "line");
  });

  it("«Money in» goes on as pay on a date, and Back asks the question afresh", async () => {
    fresh();
    const head = () => document.querySelector(".modal-header")!.className;
    expect(head()).not.toMatch(/tone-head/);
    await userEvent.click(screen.getByRole("radio", { name: /^Money in/ }));
    // The band takes the answer's colour the moment the tile is tapped.
    expect(head()).toMatch(/tone-head-income/);
    await next();
    expect(cadence(/^Once/)).toHaveAttribute("aria-checked", "true");

    // Back on the question, it is unanswered again: no tile marked, no colour, and Next will not pass until one is tapped,
    // even the same one.
    await userEvent.click(screen.getByRole("button", { name: /Back/ }));
    expect(screen.getByRole("radio", { name: /^Money in/ })).toHaveAttribute("aria-checked", "false");
    expect(head()).not.toMatch(/tone-head/);
    await next();
    expect(screen.getByText("Choose money in or money out.")).toBeInTheDocument();
    expect(screen.queryByRole("radiogroup", { name: "How often" })).toBeNull();

    // Tapping the same answer again keeps everything that was already given.
    await userEvent.click(screen.getByRole("radio", { name: /^Money in/ }));
    expect(head()).toMatch(/tone-head-income/);
    await next();
    await userEvent.type(screen.getByLabelText(/day|date/i), "2026-12-20");
    await next();
    await userEvent.type(screen.getByLabelText(/Name/), "Bonus");
    await userEvent.type(screen.getByLabelText(/Amount/), "500");
    await next();
    await save();
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ label: "Bonus", amount: "500", date: "2026-12-20" }), "oneoff");
  });

  it("editing a figure skips the question: three steps, its kind known", () => {
    setup("line", { id: "l1", label: "Food", amount: "300" });
    expect(screen.queryByRole("radiogroup", { name: "Money in or money out?" })).toBeNull();
    expect(steps()).toEqual(["1When", "2What", "3Review"]);
  });
});

describe("«every year?» on a new cost of some months", () => {
  it("starts on «Yes» (owner, 2026-11-12) and saves it as a yearly repeat", async () => {
    setup("line", { label: "Ski", amount: "200" });
    await userEvent.click(cadence(/^Some months/));
    const group = screen.getByRole("radiogroup", { name: "Does it come back every year?" });
    expect(within(group).getByRole("radio", { name: /^Yes/ })).toBeChecked();
    expect(within(group).getByRole("radio", { name: /^No/ })).not.toBeChecked();
    expect(screen.queryByText("Pick Yes or No")).toBeNull();
    // Every year: the months are tapped one by one, no year, and they need not touch.
    await userEvent.click(screen.getByRole("button", { name: "Dec" }));
    await userEvent.click(screen.getByRole("button", { name: "Apr" }));
    await userEvent.click(screen.getByRole("button", { name: "Jan" }));
    expect(screen.getByText(/Jan, Apr, Dec, every year/)).toBeInTheDocument();
    await next();
    await next();
    await save();
    // What is shown is what is saved: the «Yes» on screen is on the draft, not only drawn — the months in the
    // year's order, from the start of the year it begins in, and no closing month beside them.
    const saved = onSave.mock.calls[0][0];
    expect(saved).toMatchObject({ yearly: true, from: "2026-01", months: [0, 3, 11] });
    expect(saved.to).toBeUndefined();
  });

  it("saves «No» as no repeat", async () => {
    setup("line", { label: "Ski", amount: "200" });
    await userEvent.click(cadence(/^Some months/));
    const group = screen.getByRole("radiogroup", { name: "Does it come back every year?" });
    // «No» first; then the months come with their year.
    await userEvent.click(within(group).getByRole("radio", { name: /^No/ }));
    await userEvent.type(screen.getAllByRole("textbox")[0], "2026-12");
    await next();
    await next();
    await save();
    expect(onSave.mock.calls[0][0].yearly).toBeUndefined();
  });
});

// «Every year» is asked in months without a year, the end of the repeat is a year, and an end month never comes before
// the first. Stored as the last run's end month in `until`.
describe("when it comes back every year", () => {
  it("one month every year, stopping after 2030: kept as its last month, Aug 2030", async () => {
    setup("line", { label: "Holiday", amount: "900" });
    await userEvent.click(cadence(/^One month every year/));
    await userEvent.click(screen.getByRole("button", { name: "Aug" }));
    await pick("Stops (optional)", "stops after 2030");
    await next();
    await next();
    expect(within(review()).getByText(/Aug · every year · stops after 2030/)).toBeInTheDocument();
    await save();
    expect(onSave.mock.calls[0][0]).toMatchObject({ from: "2026-08", yearly: true, until: "2030-08" });
  });

  it("Jan, Apr and Nov every year, stopping after 2030: its last month is Nov 2030", async () => {
    setup("line", { label: "Ski", amount: "200" });
    await userEvent.click(cadence(/^Some months/));
    for (const name of ["Jan", "Apr", "Nov"]) await userEvent.click(screen.getByRole("button", { name }));
    await pick("Stops (optional)", "stops after 2030");
    await next();
    await next();
    await save();
    expect(onSave.mock.calls[0][0]).toMatchObject({ from: "2026-01", months: [0, 3, 10], yearly: true, until: "2030-11" });
  });

  it("a season stored as Dec – Feb opens with its three months picked, and a tap takes one off", async () => {
    setup("line", { id: "ski", label: "Ski", amount: "200", from: "2026-12", to: "2027-02", yearly: true }, true);
    const pressed = () => ["Jan", "Feb", "Mar", "Nov", "Dec"].filter((name) => screen.getByRole("button", { name }).getAttribute("aria-pressed") === "true");
    expect(pressed()).toEqual(["Jan", "Feb", "Dec"]);
    await userEvent.click(screen.getByRole("button", { name: "Jan" }));
    expect(pressed()).toEqual(["Feb", "Dec"]);
    await next();
    await next();
    await save();
    expect(onSave.mock.calls[0][0]).toMatchObject({ yearly: true, months: [1, 11] });
  });

  it("an existing «stops» reads back as its year, «never» clears it", async () => {
    setup("line", { id: "ski", label: "Ski", amount: "200", from: "2026-12", to: "2027-02", yearly: true, until: "2031-02" }, true);
    expect(screen.getByLabelText("Stops (optional)").textContent).toBe("stops after 2030");
    await pick("Stops (optional)", i18n.t("planner.stopNever"));
    await next();
    await next();
    await save();
    expect(onSave.mock.calls[0][0].until).toBeUndefined();
  });

  it("just once: the last month offers nothing before the first", async () => {
    setup("line", { label: "Ski", amount: "200" });
    await userEvent.click(cadence(/^Some months/));
    await userEvent.click(within(screen.getByRole("radiogroup", { name: "Does it come back every year?" })).getByRole("radio", { name: /^No/ }));
    await userEvent.type(screen.getAllByRole("textbox")[0], "2026-12");
    expect(screen.getAllByRole("textbox")[1]).toHaveAttribute("data-min", "2026-12");
  });
});

describe("a refused step marks what is wrong, so that it shakes", () => {
  const line = () => document.querySelector<HTMLElement>(".invalid-feedback.d-block");

  it("a line of one month: the month", async () => {
    setup("line", { label: "Ski", amount: "200" });
    await userEvent.click(cadence(/^One month(?! every)/));
    expect(line()).toBeNull();
    await next();
    expect(line()?.previousElementSibling).toContainElement(screen.getAllByRole("textbox")[0]);
  });

  it("some months, every year or not: the question", async () => {
    setup("line", { label: "Ski", amount: "200" });
    await userEvent.click(cadence(/^Some months/));
    await next();
    expect(line()).toHaveTextContent(/month/i);
    expect(line()?.previousElementSibling).not.toBeNull();
  });
});

describe("the figure wizard's required fields", () => {
  it("money in or out: one question, asked in the title", () => {
    render(<EntryEditor draft={{ label: "", amount: "" }} formatCurrency={fmt} onSave={onSave} onClose={() => {}} now={NOW} />);
    expect(markedLabels(review())).toEqual(["Money in or money out?"]);
    expect(screen.getByRole("radiogroup")).toHaveAttribute("aria-required", "true");
  });

  it("an expense line: what each cadence needs, then its name and amount", async () => {
    setup("line", { label: "Food", amount: "300" });
    // How often always has an answer; every month needs nothing more.
    expect(markedLabels(review())).toEqual([]);
    await userEvent.click(cadence(/^One month(?! every)/));
    expect(markedLabels(review())).toEqual(["Which month?"]);
    await userEvent.click(cadence(/^One month every year/));
    expect(markedLabels(review())).toEqual(["Which month?"]);
    // Some months: «every year?» first; on «Yes» (its start) the months follow. «Stops» is optional.
    await userEvent.click(cadence(/^Some months/));
    expect(markedLabels(review())).toEqual(["Does it come back every year?", "Which months?"]);
    await userEvent.click(cadence(/^Every month/));
    await next();
    expect(markedLabels(review())).toEqual(["Name", "Amount each month"]);
    expect(screen.getByLabelText("Name")).toHaveAttribute("aria-required", "true");
    expect(screen.getByLabelText("Amount each month")).toHaveAttribute("aria-required", "true");
  });

  it("money coming in: its day, and how often when it repeats every few months", async () => {
    setup("oneoff", { label: "Bonus", amount: "500" });
    expect(markedLabels(review())).toEqual(["Date"]);
    await userEvent.click(cadence(/^Every few months/));
    expect(markedLabels(review())).toEqual(["Every", "First one"]);
  });
});


// The categories, which make a line a limit, are a step of their own: «What» holds only the name and the amount.
describe("a line's categories, on their own step", () => {
  const cats = [
    { id: "super", userId: "u", name: "Supermarket", type: "expense", icon: "🛒" },
    { id: "bakery", userId: "u", name: "Bakery", type: "expense", icon: "🥐" },
    { id: "pay", userId: "u", name: "Salary", type: "income", icon: "💶" },
  ] as unknown as Category[];
  const open = (draft: EntryDraft, takenBy?: Map<string, { id: string; label: string }>) => {
    onSave.mockReset();
    return render(<EntryEditor mode="line" draft={draft} formatCurrency={fmt} categories={cats} takenBy={takenBy} onSave={onSave} onClose={() => {}} now={NOW} />);
  };

  it("asks for them after the name and amount, and only the expense ones", async () => {
    open({ label: "Groceries", amount: "320" });
    const rail = screen.getAllByRole("button").map((b) => b.textContent ?? "");
    expect(rail.some((text) => /Categories/.test(text))).toBe(true);
    await next();
    // «What»: the name and the amount, nothing about categories.
    expect(screen.getByLabelText(/^Name/)).toBeInTheDocument();
    expect(screen.queryByRole("checkbox")).toBeNull();
    await next();
    expect(screen.getByText("Which categories does it cover?")).toBeInTheDocument();
    expect(screen.getAllByRole("checkbox")).toHaveLength(2);
    await userEvent.click(screen.getByRole("checkbox", { name: /Supermarket/ }));
    await next();
    // The check names them, and Save stores them.
    expect(screen.getByRole("button", { name: /Supermarket\s*Categories/ })).toBeInTheDocument();
    await save();
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ label: "Groceries", amount: "320", categoryIds: ["super"] }), "line");
  });

  it("lets a line go without any — a plain amount, said so on the check", async () => {
    open({ label: "Misc", amount: "100" });
    await next();
    await next();
    await next();
    expect(screen.getByRole("button", { name: /^None — a plain amount, not a limit/ })).toBeInTheDocument();
    await save();
    expect(onSave.mock.calls[0][0].categoryIds).toBeUndefined();
  });

  it("keeps a category another limit has, greyed and named", async () => {
    open({ label: "Groceries", amount: "320" }, new Map([["bakery", { id: "other", label: "Treats" }]]));
    await next();
    await next();
    expect(screen.getByRole("checkbox", { name: /Bakery/ })).toBeDisabled();
    expect(screen.getByText(/Treats/)).toBeInTheDocument();
  });

  it("has no categories step for money coming in", () => {
    onSave.mockReset();
    render(<EntryEditor mode="oneoff" draft={{ label: "", amount: "" }} formatCurrency={fmt} categories={cats} onSave={onSave} onClose={() => {}} now={NOW} />);
    const rail = screen.getAllByRole("button").map((b) => b.textContent ?? "");
    expect(rail.some((text) => /Categories/.test(text))).toBe(false);
  });
});
