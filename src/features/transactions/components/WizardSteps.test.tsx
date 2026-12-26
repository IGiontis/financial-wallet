import { describe, it, expect, afterEach, beforeAll } from "vitest";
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

describe("the step itself", () => {
  const moved: string[] = [];
  afterEach(() => {
    moved.length = 0;
    Reflect.deleteProperty(HTMLElement.prototype, "animate");
  });
  const wizard = (current: (typeof STEPS)[number], note = "") => (
    <div className="modal-content">
      <div className="modal-body">
        <WizardSteps steps={STEPS} current={current} onGo={() => {}} label={label} />
        <p>ask {current}</p>
        <div>{note}</div>
      </div>
      <footer>Next</footer>
    </div>
  );

  it("comes in from the side gone to, all that follows the rail; the rail and the buttons stay", () => {
    HTMLElement.prototype.animate = function (this: HTMLElement, frames: Keyframe[]) {
      moved.push(`${this.textContent}: ${frames[0].transform}`);
      return { cancel() {} } as unknown as Animation;
    } as unknown as typeof HTMLElement.prototype.animate;
    const { rerender } = render(wizard("kind", "a"));
    expect(moved).toEqual([]);
    rerender(wizard("amount", "b"));
    expect(moved).toEqual(["ask amount: translateX(36px)", "b: translateX(36px)"]);
    // Something typed is no step.
    rerender(wizard("amount", "c"));
    expect(moved).toHaveLength(2);
    rerender(wizard("kind", "d"));
    expect(moved.slice(2)).toEqual(["ask kind: translateX(-36px)", "d: translateX(-36px)"]);
  });
});
