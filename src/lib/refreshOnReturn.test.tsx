import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render } from "@testing-library/react";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { enterDemo, exitDemo } from "../demo/demoMode";
import { ACCOUNT_LISTS } from "./accountLists";
import { installRefreshOnReturn, RETURN_GAP_MS } from "./refreshOnReturn";

// Which lists are asked again on coming back to the app, and when: every ask is a read on the free plan, and one under a
// half-filled form could change what is being typed.

let client: QueryClient;
let stop: () => void;
/** What was asked for since the page opened. */
let asked: string[] = [];
const device = { online: true, visible: true };
/** How long the server takes. */
let slow: Promise<void> | undefined;

function Reads({ list, on = true }: { list: string; on?: boolean }) {
  useQuery({ queryKey: [list, "u1"], enabled: on, staleTime: Infinity, queryFn: async () => (asked.push(list), await slow, list) });
  return null;
}
const page = (lists: string[], off: string[] = []) => (
  <QueryClientProvider client={client}>
    {lists.map((list) => (
      <Reads key={list} list={list} />
    ))}
    {off.map((list) => (
      <Reads key={list} list={list} on={false} />
    ))}
  </QueryClientProvider>
);
const wait = (ms = 1) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const open = async (lists: string[], off?: string[]) => {
  const view = render(page(lists, off));
  await wait();
  asked = [];
  return view;
};
const comeBack = async () => {
  await act(async () => void document.dispatchEvent(new Event("visibilitychange")));
  await wait();
};
const awayFor = async (ms: number) => {
  await wait(ms);
  await comeBack();
};
const form = () => document.body.appendChild(Object.assign(document.createElement("div"), { className: "modal show" }));

beforeEach(() => {
  vi.useFakeTimers();
  Object.assign(device, { online: true, visible: true });
  slow = undefined;
  vi.spyOn(navigator, "onLine", "get").mockImplementation(() => device.online);
  vi.spyOn(document, "visibilityState", "get").mockImplementation(() => (device.visible ? "visible" : "hidden"));
  client = new QueryClient();
  stop = installRefreshOnReturn(client);
});
afterEach(() => {
  stop();
  client.clear();
  exitDemo();
  document.querySelectorAll(".modal").forEach((el) => el.remove());
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("back in the app", () => {
  it("asks once for each of the account's lists on screen, and for nothing else", async () => {
    const lists = Object.values(ACCOUNT_LISTS);
    await open([...lists, "exchangeRates", "userCurrency", "goalLoans"]);
    await awayFor(RETURN_GAP_MS);
    expect(asked.sort()).toEqual([...lists].sort());
  });

  it("not within two minutes of opening, nor of the last time", async () => {
    await open(["bills"]);
    await awayFor(RETURN_GAP_MS - 10);
    expect(asked).toEqual([]);
    await awayFor(10);
    expect(asked).toEqual(["bills"]);
    await comeBack();
    await awayFor(RETURN_GAP_MS - 10);
    expect(asked).toEqual(["bills"]);
    await awayFor(10);
    expect(asked).toEqual(["bills", "bills"]);
  });

  it("left open in front it asks for nothing, however long", async () => {
    await open(["bills"]);
    await wait(3 * 60 * 60 * 1000);
    expect(asked).toEqual([]);
  });

  it("nothing while hidden or offline; the connection's return asks", async () => {
    await open(["bills"]);
    device.visible = false;
    await awayFor(RETURN_GAP_MS);
    device.visible = true;
    device.online = false;
    await comeBack();
    expect(asked).toEqual([]);
    device.online = true;
    await act(async () => void window.dispatchEvent(new Event("online")));
    await wait();
    expect(asked).toEqual(["bills"]);
  });

  it("a list no page shows is read when its page opens, one that only listens is not", async () => {
    const view = await open(["bills", "debts"], ["transactions"]);
    client.setQueryData(["transactions", "u1"], "held");
    view.rerender(page(["bills"], ["transactions"]));
    await awayFor(RETURN_GAP_MS);
    expect(asked).toEqual(["bills"]);
    view.rerender(page(["bills", "debts"], ["transactions"]));
    await wait();
    expect(asked).toEqual(["bills", "debts"]);
  });

  it("a list already being read is not read twice", async () => {
    await open(["bills"]);
    let answer!: () => void;
    slow = new Promise((resolve) => (answer = resolve));
    await wait(RETURN_GAP_MS);
    void client.refetchQueries({ queryKey: ["bills"] });
    await comeBack();
    expect(asked).toEqual(["bills"]);
    answer();
    await wait();
    expect(asked).toEqual(["bills"]);
  });

  it("nothing in the demo, and nothing with no list of an account held", async () => {
    const refresh = vi.spyOn(client, "invalidateQueries");
    await open(["userCurrency"]);
    await awayFor(RETURN_GAP_MS);
    expect(refresh).not.toHaveBeenCalled();
    await open(["bills"]);
    enterDemo();
    await awayFor(RETURN_GAP_MS);
    expect(refresh).not.toHaveBeenCalled();
    expect(asked).toEqual([]);
  });

  it("stopped, it asks for nothing, not even what was waiting", async () => {
    await open(["bills"]);
    const open_ = form();
    await awayFor(RETURN_GAP_MS);
    stop();
    open_.remove();
    await wait(1000);
    await awayFor(RETURN_GAP_MS);
    expect(asked).toEqual([]);
  });
});

describe("with something half done", () => {
  it("waits for an open form, and many returns under it are one refresh", async () => {
    await open(["bills"]);
    const dialog = form();
    for (let i = 0; i < 4; i++) await awayFor(RETURN_GAP_MS);
    expect(asked).toEqual([]);
    dialog.remove();
    await wait(1000);
    expect(asked).toEqual(["bills"]);
    await awayFor(RETURN_GAP_MS);
    expect(asked).toEqual(["bills", "bills"]);
  });

  it("waits for a save on its way, and for the form opened meanwhile", async () => {
    await open(["bills"]);
    let land!: () => void;
    const save = client.getMutationCache().build(client, { mutationFn: () => new Promise<void>((resolve) => (land = resolve)) });
    void save.execute(undefined);
    await awayFor(RETURN_GAP_MS);
    await wait(5000);
    expect(asked).toEqual([]);
    const dialog = form();
    land();
    await wait(1000);
    expect(asked).toEqual([]);
    dialog.remove();
    await wait(1000);
    expect(asked).toEqual(["bills"]);
  });
});
