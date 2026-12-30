import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import { QueryClientProvider, useMutation, useQuery } from "@tanstack/react-query";
import { queryClient } from "./queryClient";
import { requireConnection } from "../shared/utils/offlinePolicy";

// The free plan pays for every load, so when the app's own client loads again is what is checked here. The later,
// silent tries of a failed load are `queryAutoRetry.test.tsx`; the rules of a return to the app, `refreshOnReturn.test.tsx`.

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

  it("switching to another window and back reads again after two minutes, not before, and once", async () => {
    const back = async () => {
      await act(async () => {
        document.dispatchEvent(new Event("visibilitychange", { bubbles: true }));
        window.dispatchEvent(new Event("focus"));
      });
      await wait(1);
    };
    openPage();
    await wait(2 * MINUTE);
    await back();
    expect(load).toHaveBeenCalledTimes(2);
    await wait(MINUTE);
    await back();
    expect(load).toHaveBeenCalledTimes(2);
    await wait(MINUTE);
    await back();
    expect(load).toHaveBeenCalledTimes(3);
  });

  it("read again with nothing changed, the page is given the very same rows", async () => {
    load.mockImplementation(async () => [{ id: "b1", dueDate: new Date(2027, 0, 5) }]);
    const seen = new Set<unknown>();
    function Rows() {
      seen.add(useQuery({ queryKey: ["bills"], queryFn: load }).data);
      return null;
    }
    render(
      <QueryClientProvider client={queryClient}>
        <Rows />
      </QueryClientProvider>,
    );
    await wait(1);
    await act(() => queryClient.refetchQueries({ queryKey: ["bills"] }));
    await wait(1);
    expect(load).toHaveBeenCalledTimes(2);
    expect([...seen].filter(Boolean)).toHaveLength(1);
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

describe("the signal drops while the app is open", () => {
  const signal = (online: boolean) => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(online);
    window.dispatchEvent(new Event(online ? "online" : "offline"));
  };
  /** The app is open, the signal drops, and then the button is pressed. */
  const pressOffline = (write: () => Promise<unknown>) => {
    function Save() {
      const { mutate, isError } = useMutation({ mutationFn: write });
      return (
        <button type="button" onClick={() => mutate()}>
          {isError ? "refused" : "save"}
        </button>
      );
    }
    render(
      <QueryClientProvider client={queryClient}>
        <Save />
      </QueryClientProvider>,
    );
    act(() => signal(false));
    act(() => screen.getByRole("button").click());
  };
  afterEach(() => {
    signal(true);
    vi.restoreAllMocks();
  });

  // Firestore's own queue is on the disk; a write kept back in memory goes with the app when it is closed.
  it("a save still reaches Firestore at once, whose queue outlives the app", async () => {
    // Offline a Firestore write stays unanswered.
    const write = vi.fn(() => new Promise<void>(() => {}));
    pressOffline(write);
    await wait(1);
    expect(write).toHaveBeenCalledOnce();
    act(() => signal(true));
    await wait(10_000);
    expect(write).toHaveBeenCalledOnce();
  });

  it("a delete that waits for a connection is refused there and then, and does not run by itself hours later", async () => {
    const deleted = vi.fn();
    pressOffline(async () => {
      requireConnection("delete");
      deleted();
    });
    await wait(1001);
    expect(screen.getByRole("button", { name: "refused" })).toBeInTheDocument();
    act(() => signal(true));
    await wait(10_000);
    expect(deleted).not.toHaveBeenCalled();
  });
});
