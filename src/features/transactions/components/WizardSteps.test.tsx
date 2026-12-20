import { describe, it, expect, beforeAll } from "vitest";
import { render, screen } from "@testing-library/react";
import i18n from "../../../i18n";
import { WizardSteps } from "./WizardSteps";

// The rail: steps passed are ✓ and their lines filled; going back takes the ✓ off the step asked again.

const STEPS = ["kind", "amount", "review"] as const;
const label = (s: string) => s;

const drawn = () => {
  const buttons = screen.getAllByRole("button");
  return {
    done: buttons.filter((b) => /stepDone/.test(b.className)).map((b) => b.textContent),
    // A step's own line is the one that leads to it; a filled one is the way already walked.
    filled: buttons.filter((b) => b.querySelector("[class*=stepLineDone]")).map((b) => b.textContent),
    current: buttons.find((b) => b.getAttribute("aria-current") === "step")?.textContent,
  };
};

beforeAll(async () => {
  await i18n.changeLanguage("en");
});

describe("WizardSteps", () => {
  it("marks the steps passed and fills the lines up to where you are", () => {
    render(<WizardSteps steps={STEPS} current="review" onGo={() => {}} label={label} />);
    expect(drawn()).toEqual({ done: ["1kind", "2amount"], filled: ["2amount", "3review"], current: "3review" });
  });

  it("takes the ✓ off a step gone back to, and empties the line after it", () => {
    const { rerender } = render(<WizardSteps steps={STEPS} current="review" onGo={() => {}} label={label} />);
    rerender(<WizardSteps steps={STEPS} current="amount" onGo={() => {}} label={label} />);
    expect(drawn()).toEqual({ done: ["1kind"], filled: ["2amount"], current: "2amount" });
  });

  it("starts with nothing passed and no line filled", () => {
    render(<WizardSteps steps={STEPS} current="kind" onGo={() => {}} label={label} />);
    expect(drawn()).toEqual({ done: [], filled: [], current: "1kind" });
  });
});
