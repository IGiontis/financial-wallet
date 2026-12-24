import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import { QueryClientProvider, useMutation, useQuery } from "@tanstack/react-query";
import { queryClient } from "./queryClient";

// The free plan pays for every load, so when the app's own client loads again is what is checked here. The later,
// silent tries of a failed load are `queryAutoRetry.test.tsx`.

const MINUTE = 60_000;
const load = vi.fn();

function Bills() {
  const { data, isError } = useQuery({ queryKey: ["bills"], queryFn: load });
  return <p>{isError ? "failed" : ((data as string | undefined) ?? "loading")}</p>;
}
const openPage = () =>
  render(
    <QueryClientProvider client={queryClient}>
      <Bills />
    </QueryClientProvider>,
  );
const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

beforeEach(() => {
  vi.useFakeTimers();
  load.mockReset().mockResolvedValue("12 bills");
});
afterEach(() => {
  queryClient.clear();
  vi.useRealTimers();
});

describe("queryClient", () => {
  it("coming back to a page within five minutes reads nothing, after that it reads again", async () => {
    const first = openPage();
    await wait(1);
    expect(screen.getByText("12 bills")).toBeInTheDocument();
    first.unmount();

    await wait(4 * MINUTE);
    const second = openPage();
    expect(screen.getByText("12 bills")).toBeInTheDocument();
    await wait(1);
    expect(load).toHaveBeenCalledTimes(1);
    second.unmount();

    await wait(2 * MINUTE);
    openPage();
    // What it had is on screen while it reads again.
    expect(screen.getByText("12 bills")).toBeInTheDocument();
    await wait(1);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("switching to another window and back reads nothing, even when the data is old", async () => {
    openPage();
    await wait(10 * MINUTE);
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange", { bubbles: true }));
      window.dispatchEvent(new Event("focus"));
    });
    await wait(1);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("a load that fails is tried once more at once, not again and again", async () => {
    load.mockRejectedValue(new Error("refused"));
    openPage();
    await wait(1);
    expect(screen.getByText("loading")).toBeInTheDocument();
    await wait(1000);
    expect(screen.getByText("failed")).toBeInTheDocument();
    await wait(1000);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("a load that failed is tried again by itself a little later", async () => {
    load.mockRejectedValueOnce(new Error("stalled")).mockRejectedValueOnce(new Error("stalled"));
    openPage();
    await wait(1001);
    expect(screen.getByText("failed")).toBeInTheDocument();
    await wait(5000);
    expect(screen.getByText("12 bills")).toBeInTheDocument();
  });

  it("a save that fails is tried once more", async () => {
    const save = vi.fn(async () => {
      throw new Error("refused");
    });
    function Save() {
      const { mutate, isError } = useMutation({ mutationFn: save });
      return (
        <button type="button" onClick={() => mutate()}>
          {isError ? "not saved" : "save"}
        </button>
      );
    }
    render(
      <QueryClientProvider client={queryClient}>
        <Save />
      </QueryClientProvider>,
    );
    act(() => screen.getByRole("button").click());
    await wait(10_000);
    expect(screen.getByRole("button", { name: "not saved" })).toBeInTheDocument();
    expect(save).toHaveBeenCalledTimes(2);
  });
});
