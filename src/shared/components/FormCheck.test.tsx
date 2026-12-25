import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18n from "../../i18n";
import { checkChanges, checkLines, checkRows, checkText } from "../../test/formCheck";
import { CheckLines, FormCheck } from "./FormCheck";

const top = { icon: "💧", title: "Water", figure: "€87.40", line: "every 2 months, on the 3" };

const english = async () => {
  await i18n.changeLanguage("en");
};
beforeAll(english);
afterEach(english);

describe("FormCheck", () => {
  it("names the record, its figure and what that figure is", () => {
    render(<FormCheck {...top} meta="Bills" />);
    expect(checkText()).toBe("💧WaterBills€87.40every 2 months, on the 3");
  });

  it("lists what changes only when something does — read out as «was … now …»", () => {
    const { rerender } = render(<FormCheck {...top} changes={[]} />);
    expect(screen.queryByRole("region", { name: "What changes" })).toBeNull();

    rerender(
      <FormCheck
        {...top}
        changes={[
          { label: "Amount", from: "€80.00", to: "€87.40" },
          { label: "Notes", from: "meter 12", to: "" },
          { label: "Pause", from: "", to: "Aug" },
          { label: "Colour", to: "changed" },
        ]}
      />,
    );
    const box = screen.getByRole("region", { name: "What changes" });
    expect(checkChanges()).toEqual([
      ["Amount", "€80.00", "€87.40"],
      ["Notes", "meter 12", "empty"],
      ["Pause", "empty", "Aug"],
      ["Colour", undefined, "changed"],
    ]);
    // The strike and the arrow say nothing aloud: the words beside them do.
    const spoken = (li: HTMLElement) => {
      const copy = li.cloneNode(true) as HTMLElement;
      copy.querySelectorAll("[aria-hidden]").forEach((el) => el.remove());
      return copy.textContent!.replace(/\s+/g, " ").trim();
    };
    expect(within(box).getAllByRole("listitem").map(spoken)).toEqual(["Amount:was €80.00 , now €87.40", "Notes:was meter 12 , now empty", "Pause:was empty , now Aug", "Colour:changed"]);
  });

  it("each row goes back to the step that asked for it", async () => {
    const onGo = vi.fn();
    render(<FormCheck {...top} onGo={onGo} rows={[{ step: "when", title: "Every 2 months", sub: "counts from Oct" }, { step: "amount", title: "The amount varies" }]} />);
    expect(checkRows()).toEqual([
      ["Every 2 months", "counts from Oct"],
      ["The amount varies", ""],
    ]);
    await userEvent.click(screen.getByRole("button", { name: /^Every 2 months/ }));
    await userEvent.click(screen.getByRole("button", { name: /^The amount varies/ }));
    expect(onGo.mock.calls).toEqual([["when"], ["amount"]]);
  });

  it("a record only read back has rows but nothing to press", () => {
    render(<FormCheck {...top} rows={[{ step: "when", title: "Every 2 months" }]} />);
    expect(screen.getByText("Every 2 months")).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it.each([
    ["en", ["notes"], "Without notes."],
    ["en", ["a pause", "notes"], "Without a pause or notes."],
    ["en", ["instalments", "a pause", "notes"], "Without instalments, a pause, or notes."],
    ["el", ["σημειώσεις"], "Χωρίς σημειώσεις."],
    ["el", ["παύση", "σημειώσεις"], "Χωρίς παύση ή σημειώσεις."],
    ["el", ["δόσεις", "παύση", "σημειώσεις"], "Χωρίς δόσεις, παύση ή σημειώσεις."],
  ])("%s: what was left empty is one sentence — %j", async (lang, without, sentence) => {
    await i18n.changeLanguage(lang);
    render(<FormCheck {...top} without={without} />);
    expect(screen.getByText(sentence)).toBeInTheDocument();
  });

  it("nothing left empty, no sentence", () => {
    render(<FormCheck {...top} without={[]} />);
    expect(checkText()).not.toContain("Without");
  });

  it("keeps the sums and the warnings of the form", () => {
    render(
      <FormCheck {...top} warning={<p role="alert">Card below zero</p>}>
        <CheckLines title="What will happen" lines={[{ label: "The card", value: "€100.00 → €12.60" }, { label: "Total", value: "€87.40", total: true, sub: "at today's rate" }]} />
      </FormCheck>,
    );
    expect(screen.getByRole("alert")).toHaveTextContent("Card below zero");
    expect(checkLines(screen.getByRole("group", { name: "What will happen" }))).toEqual([
      ["The card", "€100.00 → €12.60"],
      ["Total", "€87.40at today's rate"],
    ]);
  });
});

describe("CheckLines", () => {
  it("leads back to the step its lines come from, saying which", async () => {
    const onGo = vi.fn();
    render(<CheckLines title="Income lines" onGo={onGo} lines={[{ label: "Till", value: "+€10.00" }]} />);
    const back = screen.getByRole("button", { name: /^Change/ });
    expect(back).toHaveAccessibleDescription("Income lines");
    await userEvent.click(back);
    expect(onGo).toHaveBeenCalledOnce();
  });
});

describe("a form's check", () => {
  // [form:check]: one look for the last step of every form. The transactions keep their own body (`TransactionReview`),
  // under the same top; the goal pages hand theirs to `GoalCheck`, the bills to `BillCheck`, the incomes to `IncomeCheck`.
  // The two about names ask for one new name and show what it replaces: no answers to list.
  const NO_ANSWERS = ["features/names/CategoryMergeModal.tsx", "features/names/PayeeNameModal.tsx"];
  const SRC = join(__dirname, "../..");
  const forms = readdirSync(SRC, { recursive: true, encoding: "utf8" })
    .filter((f) => f.endsWith(".tsx") && !f.endsWith(".test.tsx"))
    .map((f) => ({ f: f.replace(/\\/g, "/"), code: readFileSync(join(SRC, f), "utf8") }));

  it("is always this piece, never rows of the form's own", () => {
    const withCheck = forms.filter(({ code }) => /step === "review" (&&|\?) \(|"review"\] as const/.test(code));
    expect(withCheck.length).toBeGreaterThan(8);
    expect(withCheck.filter(({ code }) => !/<(FormCheck|BillCheck|GoalCheck|IncomeCheck|TransactionReview)\b/.test(code)).map(({ f }) => f).sort()).toEqual(NO_ANSWERS);
    expect(forms.filter(({ code }) => /\b(wizCard|wizRow|wizStatic|reviewRows)\b/.test(code)).map(({ f }) => f)).toEqual([]);
  });
});
