import { describe, it, expect, beforeAll } from "vitest";
import { render, screen } from "@testing-library/react";
import i18n from "../../i18n";
import { ActionButton } from "./ActionButton";
import styles from "./ActionButton.module.css";

beforeAll(async () => {
  await i18n.changeLanguage("en");
});

describe("ActionButton", () => {
  it("takes its look from what it does", () => {
    render(
      <>
        <ActionButton intent="save">Save</ActionButton>
        <ActionButton intent="back">Back</ActionButton>
        <ActionButton intent="danger">Remove</ActionButton>
        <ActionButton intent="spend">Expense</ActionButton>
        <ActionButton intent="quiet">History</ActionButton>
      </>,
    );
    expect(screen.getByRole("button", { name: "Save" })).toHaveClass("btn-primary");
    expect(screen.getByRole("button", { name: "Back" })).toHaveClass("btn-outline-secondary");
    expect(screen.getByRole("button", { name: "Remove" })).toHaveClass("btn-outline-danger");
    expect(screen.getByRole("button", { name: "Expense" })).toHaveClass("btn-outline-danger");
    expect(screen.getByRole("button", { name: "History" })).toHaveClass("btn-outline-secondary", styles.dashed);
  });

  it("is dashed when asked, in its own colour, and never when it is filled", () => {
    render(
      <>
        <ActionButton intent="accent" dashed>
          Add one more
        </ActionButton>
        <ActionButton intent="save" dashed>
          Save
        </ActionButton>
        <ActionButton intent="secondary">Plain</ActionButton>
      </>,
    );
    expect(screen.getByRole("button", { name: "Add one more" })).toHaveClass("btn-outline-primary", styles.dashed);
    expect(screen.getByRole("button", { name: "Save" })).not.toHaveClass(styles.dashed);
    expect(screen.getByRole("button", { name: "Plain" })).not.toHaveClass(styles.dashed);
  });

  it("while busy is locked and says it is working, keeping its own word for its width", () => {
    render(
      <ActionButton intent="save" busy>
        Save
      </ActionButton>,
    );
    const button = screen.getByRole("button");
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute("aria-busy", "true");
    expect(button).toHaveTextContent(i18n.t("common.saving"));
    // The resting word stays in the cell, hidden, so the button does not change width.
    expect(button.textContent).toContain("Save");
  });

  it("sizes sm and lg map to Bootstrap's, md is the default", () => {
    render(
      <>
        <ActionButton intent="next" size="sm">
          Small
        </ActionButton>
        <ActionButton intent="next">Normal</ActionButton>
      </>,
    );
    expect(screen.getByRole("button", { name: "Small" })).toHaveClass("btn-sm");
    expect(screen.getByRole("button", { name: "Normal" })).not.toHaveClass("btn-sm");
  });
});
