import { useState } from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { FormFeedback, Label } from "reactstrap";
import { MoneyInput } from "./MoneyInput";

// The one amount field: the number, and at its END a grey cell with the sign of the currency it is TYPED in — never
// «Ποσό (EUR)» in the label, never a cell a form makes itself.

const money = vi.hoisted(() => ({ displayCurrency: "USD" }));
vi.mock("../hooks/useCurrencyConverter", () => ({ useCurrencyConverter: () => ({ displayCurrency: money.displayCurrency, baseCurrency: "EUR" }) }));

beforeEach(() => {
  money.displayCurrency = "USD";
});

const field = (props: Partial<Parameters<typeof MoneyInput>[0]> = {}) =>
  render(
    <>
      <Label for="amount">Amount</Label>
      <MoneyInput id="amount" value="" onChange={() => {}} {...props} />
    </>,
  );

describe("a figure that will not do", () => {
  const Form = ({ invalid }: { invalid?: boolean }) => {
    const [value, setValue] = useState("");
    return <MoneyInput id="amount" ariaLabel="Amount" value={value} onChange={setValue} invalid={invalid} wrong={!(Number(value) > 0)} />;
  };
  const box = () => screen.getByLabelText("Amount");
  const type = (value: string) => fireEvent.change(box(), { target: { value } });

  it("is said when the field is left, not while it is typed", () => {
    render(<Form />);
    type("0");
    expect(box()).not.toHaveClass("is-invalid");
    fireEvent.blur(box());
    expect(box()).toHaveClass("is-invalid");
    // Typed again, it waits again: «0» on the way to «0,5» is no mistake.
    type("");
    type("0");
    expect(box()).not.toHaveClass("is-invalid");
    type("0.5");
    fireEvent.blur(box());
    expect(box()).not.toHaveClass("is-invalid");
  });

  it("left by pressing a button, it waits for the press to end: a line that moves the button would lose the tap", async () => {
    render(<Form />);
    type("0");
    fireEvent.mouseDown(document.body);
    fireEvent.blur(box());
    expect(box()).not.toHaveClass("is-invalid");
    fireEvent.mouseUp(document.body);
    expect(box()).not.toHaveClass("is-invalid");
    await waitFor(() => expect(box()).toHaveClass("is-invalid"));
  });

  it("left empty it waits for the form", () => {
    const { rerender } = render(<Form />);
    fireEvent.blur(box());
    expect(box()).not.toHaveClass("is-invalid");
    rerender(<Form invalid />);
    expect(box()).toHaveClass("is-invalid");
  });

  it("no form waits for «Next» to say it: an amount with a red of its own gives `wrong`, or checks as it is left", () => {
    // Rows whose one message is under the whole list, shown at «Next».
    const LISTS = ["AccountsPage.tsx", "ClosingWizard.tsx"];
    const files = (dir: string): string[] => readdirSync(dir).flatMap((name) => (statSync(join(dir, name)).isDirectory() ? files(join(dir, name)) : /(?<!\.test)\.tsx$/.test(name) ? [join(dir, name)] : []));
    const late = files("src/features").flatMap((file) =>
      [...readFileSync(file, "utf8").matchAll(/<MoneyInput\b[\s\S]*?\n?\s*\/?>(?=\s*(?:\n|<|\{))/g)]
        .filter(([tag]) => /invalid=\{[^\n]*\b(tried|touched)\b/.test(tag) && !/\b(wrong|onBlur)=/.test(tag))
        .map(() => file),
    );
    expect(late.filter((file) => !LISTS.some((name) => file.endsWith(name)))).toEqual([]);
  });
});

describe("MoneyInput", () => {
  it("shows the display currency's sign when no currency is given", () => {
    const { unmount } = field();
    expect(screen.getByLabelText("Amount").nextElementSibling).toHaveTextContent(/^\$$/);
    unmount();
    money.displayCurrency = "GBP";
    field();
    expect(screen.getByLabelText("Amount").nextElementSibling).toHaveTextContent(/^£$/);
  });

  it("shows the sign of the currency the figure is typed in, not the one on screen", () => {
    field({ currency: "EUR" });
    const cell = screen.getByLabelText("Amount").nextElementSibling!;
    expect(cell).toHaveTextContent(/^€$/);
    // The code is still there for whoever hovers it.
    expect(cell).toHaveAttribute("title", "EUR");
  });

  it("puts the cell AFTER the number, inside the field, with the feedback after it", () => {
    field({ invalid: true, children: <FormFeedback>Needed</FormFeedback> });
    const input = screen.getByLabelText("Amount");
    const group = input.parentElement!;
    expect(group).toHaveClass("input-group");
    expect(group.firstElementChild).toBe(input);
    expect(input.nextElementSibling).toHaveClass("input-group-text");
    // A FormFeedback shows only as a sibling of the invalid input.
    expect(group.lastElementChild).toHaveClass("invalid-feedback");
    expect(input).toHaveClass("is-invalid");
  });

  it("needs no currency in its label: the label names the amount, the field reads as one", () => {
    field({ currency: "EUR" });
    const label = screen.getByText("Amount");
    expect(label.textContent).toBe("Amount");
    expect(screen.getByLabelText("Amount")).toHaveAttribute("id", "amount");
    // The sign is not part of the field's accessible name.
    expect(screen.getByRole("textbox", { name: "Amount" })).toBeInTheDocument();
  });

  it("hands back the figure with a dot, whichever separator was typed, and keeps the field's own settings", () => {
    const onChange = vi.fn();
    field({ onChange, min: 0, required: true, autoFocus: true });
    const input = screen.getByLabelText("Amount");
    fireEvent.change(input, { target: { value: "12.5" } });
    expect(onChange).toHaveBeenLastCalledWith("12.5");
    // An iPhone's Greek keypad types a comma.
    fireEvent.change(input, { target: { value: "3,44" } });
    expect(onChange).toHaveBeenLastCalledWith("3.44");
    // (That «3,44» stays on screen as typed is `DecimalInput`'s own test.)
    // Never the browser's number box, which iOS refuses the comma in.
    expect(input).toHaveAttribute("type", "text");
    expect(input).toHaveAttribute("inputmode", "decimal");
    expect(input).toHaveAttribute("aria-required", "true");
    expect(input).toHaveFocus();
  });

  it("takes a minus only where the form allows a figure below zero", () => {
    const onChange = vi.fn();
    const { unmount } = field({ onChange });
    fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "-5" } });
    expect(onChange).not.toHaveBeenCalled();
    unmount();
    field({ onChange, min: null });
    fireEvent.change(screen.getByLabelText("Amount"), { target: { value: "-5" } });
    expect(onChange).toHaveBeenLastCalledWith("-5");
  });

  it("as free text (read with parseAmount) has no min or step and no autofill", () => {
    field({ type: "text" });
    const input = screen.getByLabelText("Amount");
    expect(input).toHaveAttribute("type", "text");
    expect(input).toHaveAttribute("inputmode", "decimal");
    expect(input).not.toHaveAttribute("min");
    expect(input).not.toHaveAttribute("step");
    expect(input).toHaveAttribute("autocomplete", "off");
  });
});

// The habit it replaced must not come back: a form's own currency cell, or the
// currency in parentheses after a label.
const SRC = join(__dirname, "..", "..");
const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return files(path);
    return /\.tsx$/.test(name) && !/\.test\.tsx$/.test(name) ? [path] : [];
  });

describe("amount fields across the app", () => {
  it("never hand-build a currency cell nor write the currency after a label", () => {
    const handMadeCell = /<InputGroupText[^>]*>\s*\{\s*(baseCurrency|displayCurrency|sign|symbol|currencySymbol\([^)]*\))\s*\}\s*<\/InputGroupText>/;
    const codeInLabel = /\(\{\s*(displayCurrency|baseCurrency)\s*\}\)|\(\$\{\s*(displayCurrency|baseCurrency)\s*\}\)/;
    const offenders = files(SRC)
      .filter((path) => !path.endsWith(join("shared", "components", "MoneyInput.tsx")))
      .filter((path) => {
        const text = readFileSync(path, "utf8");
        return handMadeCell.test(text) || codeInLabel.test(text);
      })
      .map((path) => relative(SRC, path));
    expect(offenders).toEqual([]);
  });
});
