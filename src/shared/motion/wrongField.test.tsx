import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useState } from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import "../../i18n";
import { ActionButton, type ButtonIntent } from "../buttons";
import { showWhatIsWrong } from "./wrongField";

// A refused «Next» or «Save» shows the field that is wrong: a shake, and the focus.

const shaken: string[] = [];
beforeEach(() => {
  vi.useFakeTimers();
  shaken.length = 0;
  HTMLElement.prototype.animate = function (this: HTMLElement) {
    shaken.push(this.id);
    return {} as Animation;
  } as unknown as typeof HTMLElement.prototype.animate;
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(HTMLElement.prototype, "animate");
});

/** A form that checks in the background and marks what is empty after `wait` ms. */
function Form({ intent = "next", wait = 50, group = false }: { intent?: ButtonIntent; wait?: number; group?: boolean }) {
  const [tried, setTried] = useState(false);
  return (
    <form onSubmit={(e) => e.preventDefault()}>
      <input id="fine" />
      {group ? (
        <>
          <div id="question">
            <button type="button" id="yes" />
          </div>
          {tried && <div className="invalid-feedback d-block">answer it</div>}
        </>
      ) : (
        <>
          <input id="amount" className={tried ? "is-invalid" : ""} />
          <input id="payee" aria-invalid={tried} />
        </>
      )}
      <ActionButton intent={intent} type="button" onClick={() => setTimeout(() => setTried(true), wait)}>
        Go
      </ActionButton>
    </form>
  );
}
const press = async () => {
  fireEvent.click(screen.getByRole("button", { name: "Go" }));
  // In small steps: what is drawn waits for the end of each `act`.
  for (let ms = 0; ms < 600; ms += 20) await act(() => vi.advanceTimersByTimeAsync(20));
};

describe("a refused form", () => {
  it.each(["next", "save", "confirm"] as const)("«%s» shakes every wrong field, once, and focuses the first", async (intent) => {
    render(<Form intent={intent} />);
    await press();
    expect(shaken).toEqual(["amount", "payee"]);
    expect(document.activeElement?.id).toBe("amount");
  });

  it("a question with no field of its own: its tiles shake, and the first of them has the focus", async () => {
    render(<Form group />);
    await press();
    expect(shaken).toEqual(["question"]);
    expect(document.activeElement?.id).toBe("yes");
  });

  it("does nothing where nothing is wrong, or for a button that goes nowhere", async () => {
    const { unmount } = render(<Form wait={5000} />);
    await press();
    unmount();
    render(<Form intent="back" />);
    await press();
    expect(shaken).toEqual([]);
    expect(document.activeElement).toBe(document.body);
  });

  it.each(["focus", "input"] as const)("lets go once the reader has moved on (%s): the red that comes late does not pull them away", async (act_) => {
    render(<Form wait={150} />);
    const payee = document.querySelector<HTMLInputElement>("#payee")!;
    if (act_ === "input") payee.focus();
    fireEvent.click(screen.getByRole("button", { name: "Go" }));
    await act(() => vi.advanceTimersByTimeAsync(100));
    if (act_ === "focus") payee.focus();
    else fireEvent.input(payee, { target: { value: "D" } });
    for (let ms = 0; ms < 600; ms += 20) await act(() => vi.advanceTimersByTimeAsync(20));
    expect(document.activeElement).toBe(payee);
    expect(shaken).toEqual([]);
  });

  it("looks only in the button's own window: what is wrong on the page behind stays as it is", async () => {
    render(
      <main>
        <input id="behind" aria-invalid />
        <div className="modal-content">
          <button type="button">In the window</button>
        </div>
        <button type="button">On the page</button>
      </main>,
    );
    for (const name of ["In the window", "On the page"]) showWhatIsWrong(screen.getByRole("button", { name }));
    await vi.advanceTimersByTimeAsync(1000);
    expect(shaken).toEqual([]);
  });

  it("only focuses it where less motion is asked for", async () => {
    vi.stubGlobal("matchMedia", (media: string) => ({ matches: media.includes("reduce"), media, addEventListener() {}, removeEventListener() {} }));
    render(<Form />);
    await press();
    expect(shaken).toEqual([]);
    expect(document.activeElement?.id).toBe("amount");
  });
});
