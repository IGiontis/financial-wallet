import { describe, expect, it, vi } from "vitest";
import { act, render, renderHook, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useRunOnce } from "./useRunOnce";

const { reportAppError } = vi.hoisted(() => ({ reportAppError: vi.fn() }));
vi.mock("../../lib/errorReport", () => ({ reportAppError }));

/** An action that ends only when told to. */
function gate<T = string>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const action = vi.fn(
    () =>
      new Promise<T>((yes, no) => {
        resolve = yes;
        reject = no;
      }),
  );
  return { action, resolve: (v: T) => resolve(v), reject: (e: unknown) => reject(e) };
}

function DeleteOne({ action }: { action: () => Promise<unknown> }) {
  const [run, running] = useRunOnce();
  return (
    <button type="button" disabled={running} onClick={() => void run(action)}>
      Delete
    </button>
  );
}

describe("useRunOnce", () => {
  it("two calls before the screen redraws run the action once, and the second hears undefined", async () => {
    const write = gate();
    const { result } = renderHook(() => useRunOnce());
    let first!: Promise<string | undefined>;
    let second!: Promise<string | undefined>;
    act(() => {
      const [run] = result.current;
      first = run(write.action);
      second = run(write.action);
    });
    expect(write.action).toHaveBeenCalledTimes(1);
    await expect(second).resolves.toBeUndefined();
    await act(async () => write.resolve("gone"));
    await expect(first).resolves.toBe("gone");
  });

  it("locks the button for as long as the action runs, then opens it for the next one", async () => {
    const write = gate();
    render(<DeleteOne action={write.action} />);
    const button = screen.getByRole("button", { name: "Delete" });
    await userEvent.dblClick(button);
    expect(write.action).toHaveBeenCalledTimes(1);
    expect(button).toBeDisabled();

    await act(async () => write.resolve("done"));
    expect(button).toBeEnabled();
    await userEvent.click(button);
    expect(write.action).toHaveBeenCalledTimes(2);
  });

  it("an action that fails, late or at once, never rejects and lets go of the lock", async () => {
    const write = gate();
    const { result } = renderHook(() => useRunOnce());
    let answer!: Promise<unknown>;
    act(() => {
      answer = result.current[0](write.action);
    });
    expect(result.current[1]).toBe(true);
    await act(async () => write.reject(new Error("refused")));
    await expect(answer).resolves.toBeUndefined();
    expect(result.current[1]).toBe(false);

    await act(async () => {
      await expect(
        result.current[0](() => {
          throw new Error("at once");
        }),
      ).resolves.toBeUndefined();
    });
    expect(result.current[1]).toBe(false);

    await act(async () => {
      await expect(result.current[0](() => "saved")).resolves.toBe("saved");
    });
  });

  it("two buttons each have a lock of their own", async () => {
    const a = gate();
    const b = gate();
    render(
      <>
        <DeleteOne action={a.action} />
        <DeleteOne action={b.action} />
      </>,
    );
    const [first, second] = screen.getAllByRole("button");
    await userEvent.click(first);
    expect(second).toBeEnabled();
    await userEvent.click(second);
    expect(b.action).toHaveBeenCalledTimes(1);
    await act(async () => {
      a.resolve("");
      b.resolve("");
    });
  });

  it("what the action did not catch itself is told to us, once", async () => {
    reportAppError.mockClear();
    const { result } = renderHook(() => useRunOnce());
    const broke = new Error("broke");
    await act(async () => void (await result.current[0](() => Promise.reject(broke))));
    expect(reportAppError).toHaveBeenCalledExactlyOnceWith(broke);
    await act(async () => void (await result.current[0](() => "fine")));
    expect(reportAppError).toHaveBeenCalledTimes(1);
  });
});
