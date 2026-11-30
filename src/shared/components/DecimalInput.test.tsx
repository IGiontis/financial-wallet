import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { useState } from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import { DecimalInput } from "./DecimalInput";

// SOS (owner, 2026-11-30): on a friend's iPhone «3,44» and «3.44» could not be
// typed — iOS Safari's number box refuses the Greek keypad's comma, or reports
// the half-typed «3,» as no value and the form wiped it. Every figure with
// decimals is now a text box with the decimal keypad that takes either mark.

/** A form that stores the figure as a NUMBER, the way most of ours do. */
function NumberForm({ start = "" as number | "" }) {
  const [stored, setStored] = useState<number | "">(start);
  return (
    <>
      <DecimalInput aria-label="Figure" value={stored} onChange={(v) => setStored(v === "" ? "" : Number(v))} />
      <output data-testid="stored">{String(stored)}</output>
      <button type="button" onClick={() => setStored("")}>
        Reset
      </button>
      <button type="button" onClick={() => setStored(12.5)}>
        Set
      </button>
    </>
  );
}

const box = () => screen.getByLabelText("Figure") as HTMLInputElement;
const typeIn = (text: string) => fireEvent.change(box(), { target: { value: text } });
const stored = () => screen.getByTestId("stored").textContent;

describe("DecimalInput", () => {
  it("takes «3,44» and «3.44» alike and the form gets the same figure", () => {
    render(<NumberForm />);
    typeIn("3,44");
    expect(stored()).toBe("3.44");
    expect(box().value).toBe("3,44");
    typeIn("3.44");
    expect(stored()).toBe("3.44");
    expect(box().value).toBe("3.44");
  });

  it("keeps a half-typed figure on screen while the form already holds the number", () => {
    render(<NumberForm />);
    typeIn("3");
    typeIn("3,");
    // The form holds 3 — the comma stays where it was typed, ready for «44».
    expect(stored()).toBe("3");
    expect(box().value).toBe("3,");
    typeIn("3,4");
    typeIn("3,40");
    expect(stored()).toBe("3.4");
    expect(box().value).toBe("3,40");
  });

  it("refuses what is not a figure: letters, a second separator, a minus", () => {
    render(<NumberForm />);
    typeIn("3,4");
    for (const bad of ["3,4a", "3,4,5", "3.4.5", "-3", "1.234,5", "e5"]) {
      typeIn(bad);
      expect(box().value, bad).toBe("3,4");
    }
    expect(stored()).toBe("3.4");
  });

  it("shows what the FORM puts there: a reset empties it, a new figure replaces it", () => {
    render(<NumberForm start={7} />);
    expect(box().value).toBe("7");
    typeIn("8,5");
    fireEvent.click(screen.getByText("Reset"));
    expect(box().value).toBe("");
    fireEvent.click(screen.getByText("Set"));
    expect(box().value).toBe("12.5");
  });

  it("is a text box with the decimal keypad, never the browser's number box", () => {
    render(<NumberForm />);
    expect(box()).toHaveAttribute("type", "text");
    expect(box()).toHaveAttribute("inputmode", "decimal");
    expect(box()).toHaveAttribute("autocomplete", "off");
  });
});

// The habit must not come back: a number box with decimals (`step` with a
// fraction or `inputMode="decimal"`) anywhere but a whole-number field.
const SRC = join(__dirname, "..", "..");
const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return files(path);
    return /\.tsx$/.test(name) && !/\.test\.tsx$/.test(name) ? [path] : [];
  });

describe("decimal fields across the app", () => {
  it("never use the browser's number box for a figure with decimals", () => {
    const tag = /<Input\b[^>]*?type="number"[^>]*?>/gs;
    const decimals = /step=(?:"0\.\d+"|\{0\.\d+\})|inputMode="decimal"/;
    const offenders = files(SRC).flatMap((path) => {
      const text = readFileSync(path, "utf8");
      return [...text.matchAll(tag)].filter((m) => decimals.test(m[0])).map(() => relative(SRC, path));
    });
    expect(offenders).toEqual([]);
  });
});
