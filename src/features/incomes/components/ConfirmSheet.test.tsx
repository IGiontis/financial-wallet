import { beforeAll, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18n from "../../../i18n";
import { ConfirmSheet } from "./ConfirmSheet";

// The question in front of what cannot be taken back: only its own button says yes, once, and offline it says why it waits.

beforeAll(async () => {
  await i18n.changeLanguage("en");
});

/** The dialogs listen for the key's release, by its code. */
const pressEsc = () => fireEvent.keyUp(screen.getByRole("dialog"), { key: "Escape", keyCode: 27 });

const ask = (extra: { onConfirm?: () => Promise<unknown>; lockedReason?: string } = {}) => {
  const onConfirm = vi.fn(extra.onConfirm);
  const onClose = vi.fn();
  render(<ConfirmSheet title="Delete “Salary”?" body="It goes for good." confirmLabel="Delete" lockedReason={extra.lockedReason} onConfirm={onConfirm} onClose={onClose} />);
  return { onConfirm, onClose };
};

describe("ConfirmSheet", () => {
  it("Enter or Space, still under the finger as it opens, says yes to nothing", async () => {
    const { onConfirm } = ask();
    await userEvent.keyboard("{Enter} ");
    expect(onConfirm).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(onConfirm).toHaveBeenCalledOnce();
  });

  it("Cancel and Esc leave everything as it was", async () => {
    const { onConfirm, onClose } = ask();
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    pressEsc();
    expect(onClose).toHaveBeenCalledTimes(2);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("pressed twice it runs once, and there is no way out until the answer", async () => {
    let answer!: () => void;
    const { onConfirm, onClose } = ask({ onConfirm: () => new Promise<void>((resolve) => (answer = resolve)) });
    await userEvent.dblClick(screen.getByRole("button", { name: "Delete" }));
    expect(onConfirm).toHaveBeenCalledOnce();
    expect(screen.getByRole("button", { name: "Deleting..." })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();
    pressEsc();
    expect(onClose).not.toHaveBeenCalled();
    await act(async () => answer());
    expect(screen.getByRole("button", { name: "Cancel" })).toBeEnabled();
  });

  it("waiting for a connection: says why, in words, and cannot be confirmed", async () => {
    const { onConfirm } = ask({ lockedReason: "Deleting waits for a connection." });
    expect(screen.getByText("Deleting waits for a connection.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Delete" })).toBeDisabled();
    await userEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(onConfirm).not.toHaveBeenCalled();
  });
});
