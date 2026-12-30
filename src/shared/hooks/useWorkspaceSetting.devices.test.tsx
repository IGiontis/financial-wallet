import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook } from "@testing-library/react";
import { onlineManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { toast } from "react-toastify";
import { fs } from "../../test/queuedServer";

// Two devices on one account. This one runs the app over the server of `queuedServer.ts`; the phone writes the same document
// behind its back. Every list below is `[{ id, … }]`, changed by id.

const calls = vi.hoisted(() => ({ reads: 0, writes: [] as unknown[] }));
vi.mock("../../firebase/firestoreApi", async () => {
  const { api } = (await import("../../test/queuedServer")).fs;
  return {
    ...api,
    getDocFromServer: (ref: Parameters<typeof api.getDocFromServer>[0]) => {
      calls.reads += 1;
      return api.getDocFromServer(ref);
    },
    updateDoc: (ref: Parameters<typeof api.updateDoc>[0], data: Record<string, unknown>) => {
      const [key] = Object.keys(data);
      calls.writes.push(data[key]);
      return api.updateDoc(ref, data);
    },
  };
});
vi.mock("../../firebase/config", () => ({ db: {}, auth: {} }));
// Signed out, the server takes nothing more: what was queued must have landed before (`signOutToDemo` waits for it).
vi.mock("firebase/auth", () => ({
  GoogleAuthProvider: class GoogleAuthProvider {},
  signOut: vi.fn(async () => {
    fs.state.refuse = () => true;
  }),
}));
const left = vi.hoisted(() => ({ for: [] as string[] }));
vi.mock("../../demo/demoMode", async (original) => ({ ...(await original<typeof import("../../demo/demoMode")>()), showDemo: (path: string) => void left.for.push(path) }));
vi.mock("../../lib/localStore", async () => (await import("../../test/queuedServer")).fs.localStore);
vi.mock("react-toastify", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("./useAuth", () => ({ useAuth: () => ({ currentUser: { uid: "u1" } }) }));

import { ACCOUNT_COPY_MS, ASK_AGAIN_MS, LATE_KEY, resetWorkspaceDeviceCache, useWorkspace, useWorkspaceSetting } from "./useWorkspaceSetting";
import { claimDevice, forgetAccountStorage } from "../../lib/sessionHint";
import { useSignOut } from "../../features/layout/useProfile";

import { ACCOUNTS_KEY, CHECK_INS_KEY } from "../../features/accounts/accountsUtils";

type Row = { id: string; n?: number };
const KEY = "planner-lines";
const add = (row: Row) => (list: Row[]) => (list.some((r) => r.id === row.id) ? list : [...list, row]);
const put = (row: Row) => (list: Row[]) => list.map((r) => (r.id === row.id ? row : r));
const drop = (id: string) => (list: Row[]) => list.filter((r) => r.id !== id);

let client: QueryClient;
const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
/** The pause after the last change, the read, the write and its answer. */
const settled = () => pass(1000);

const workspace = () => fs.state.server.get("users/u1")!.workspace as Record<string, unknown>;
const stored = (key = KEY) => workspace()[key] as Row[];
const ids = (list: Row[]) => list.map((r) => r.id);
/** The phone's change, whole on the server at once. */
const phone = (change: (list: Row[]) => Row[], key = KEY) => fs.elsewhere({ "users/u1": { workspace: { ...workspace(), [key]: change(stored(key) ?? []) } } });

async function open(list: Row[] | undefined = [{ id: "a", n: 1 }], more: Record<string, unknown> = {}) {
  fs.reset({ "users/u1": { id: "u1", workspace: { ...(list && { [KEY]: list }), ...more } } });
  const hook = renderHook(() => useWorkspaceSetting<Row[]>(KEY, []), { wrapper });
  await pass(50);
  calls.reads = 0;
  calls.writes = [];
  const change = (next: Row[] | ((list: Row[]) => Row[])) => act(() => hook.result.current[1](next));
  return { ...hook, change, shown: () => hook.result.current[0] };
}
const hide = () => {
  vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
  act(() => void document.dispatchEvent(new Event("visibilitychange")));
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2027, 0, 15, 10));
  vi.spyOn(navigator, "onLine", "get").mockImplementation(() => fs.state.online);
  localStorage.clear();
  resetWorkspaceDeviceCache();
  fs.state.refuse = undefined;
  left.for = [];
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  vi.mocked(toast.error).mockClear();
});
afterEach(async () => {
  // While something still listens: the queries go by the browser's last word on the connection.
  act(() => fs.signal(true));
  cleanup();
  await pass(ACCOUNT_COPY_MS + 1000);
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("a list changed on both devices", () => {
  it("keeps what the phone added, on the account, on screen and in this device's copy", async () => {
    const pc = await open();
    phone(add({ id: "phone" }));
    pc.change(add({ id: "pc" }));
    // At once, before anyone is asked.
    await pass(1);
    expect(ids(pc.shown())).toEqual(["a", "pc"]);
    await settled();
    expect(ids(stored())).toEqual(["a", "phone", "pc"]);
    expect(pc.shown()).toEqual(stored());
    expect(JSON.parse(localStorage.getItem(KEY)!)).toEqual(stored());
    expect(calls).toMatchObject({ reads: 1, writes: [expect.anything()] });
  });

  it("what the phone deleted stays deleted when another entry is changed here", async () => {
    const pc = await open([{ id: "a", n: 1 }, { id: "b", n: 2 }]);
    phone(drop("a"));
    pc.change(put({ id: "b", n: 20 }));
    await settled();
    expect(stored()).toEqual([{ id: "b", n: 20 }]);
    expect(pc.shown()).toEqual([{ id: "b", n: 20 }]);
  });

  it("the same entry on both: the last one saved", async () => {
    const pc = await open();
    phone(put({ id: "a", n: 5 }));
    pc.change(put({ id: "a", n: 7 }));
    await settled();
    expect(stored()).toEqual([{ id: "a", n: 7 }]);
  });

  it("nothing changed elsewhere: the screen keeps the very same value", async () => {
    const pc = await open();
    pc.change(add({ id: "pc" }));
    await pass(1);
    const before = pc.shown();
    await settled();
    expect(pc.shown()).toBe(before);
    expect(calls.writes).toHaveLength(1);
  });

  it("nothing to write when the account already says it, in whatever order its fields come", async () => {
    const pc = await open([{ id: "a", n: 1 }]);
    phone(() => [{ n: 9, id: "a" }]);
    pc.change(put({ id: "a", n: 9 }));
    await settled();
    expect(calls).toEqual({ reads: 1, writes: [] });
    expect(pc.shown()).toEqual([{ id: "a", n: 9 }]);
  });
});

describe("changes one after the other", () => {
  it("all of a burst are made on the account's copy, in order, for one read and one write", async () => {
    const pc = await open();
    phone(add({ id: "phone" }));
    pc.change(add({ id: "x", n: 1 }));
    pc.change(put({ id: "x", n: 2 }));
    pc.change(drop("a"));
    await settled();
    expect(stored()).toEqual([{ id: "phone" }, { id: "x", n: 2 }]);
    expect(calls).toMatchObject({ reads: 1, writes: [expect.anything()] });
  });

  it("one made while the account is being read goes with it, once", async () => {
    const pc = await open();
    fs.state.readMs = 400;
    phone(add({ id: "phone" }));
    const count = vi.fn((list: Row[]) => list.map((r) => (r.id === "a" ? { ...r, n: r.n! + 1 } : r)));
    pc.change(count);
    await pass(800);
    expect(calls).toEqual({ reads: 1, writes: [] });
    pc.change(add({ id: "late" }));
    await pass(1);
    expect(ids(pc.shown())).toEqual(["a", "late"]);
    await pass(2500);
    // Counted up once, though it was made both here and on the account's copy.
    expect(stored()).toEqual([{ id: "a", n: 2 }, { id: "phone" }, { id: "late" }]);
    expect(pc.shown()).toEqual(stored());
    expect(count).toHaveBeenCalledTimes(2);
    expect(calls).toMatchObject({ reads: 1, writes: [expect.anything()] });
  });

  it("one made while a write is on its way finds that write in the account's copy", async () => {
    const pc = await open();
    fs.state.ackMs = 3000;
    pc.change(add({ id: "one" }));
    await pass(750);
    expect(calls.writes).toHaveLength(1);
    expect(ids(stored())).toEqual(["a"]);
    pc.change(add({ id: "two" }));
    await pass(8000);
    expect(ids(stored())).toEqual(["a", "one", "two"]);
    expect(ids(pc.shown())).toEqual(["a", "one", "two"]);
  });

  it("two screens on the same list send together", async () => {
    const pc = await open();
    const other = renderHook(() => useWorkspaceSetting<Row[]>(KEY, []), { wrapper });
    pc.change(add({ id: "one" }));
    act(() => other.result.current[1](add({ id: "two" })));
    await settled();
    expect(ids(stored())).toEqual(["a", "one", "two"]);
    expect(calls).toMatchObject({ reads: 1, writes: [expect.anything()] });
  });

  it("two keys changed together share the read", async () => {
    const pc = await open([{ id: "a" }], { incomes: [{ id: "i" }] });
    const incomes = renderHook(() => useWorkspaceSetting<Row[]>("incomes", []), { wrapper });
    phone(add({ id: "phone" }), "incomes");
    pc.change(add({ id: "pc" }));
    act(() => incomes.result.current[1](add({ id: "j" })));
    await settled();
    expect(ids(stored())).toEqual(["a", "pc"]);
    expect(ids(stored("incomes"))).toEqual(["i", "phone", "j"]);
    expect(calls.reads).toBe(1);
  });

  it("an answer asked for before a change is not used for it", async () => {
    const pc = await open([{ id: "a" }], { incomes: [{ id: "i" }] });
    const incomes = renderHook(() => useWorkspaceSetting<Row[]>("incomes", []), { wrapper });
    fs.state.readMs = 1500;
    pc.change(add({ id: "pc" }));
    await pass(710);
    act(() => incomes.result.current[1](add({ id: "j" })));
    await pass(5000);
    expect(calls.reads).toBe(2);
    expect(ids(stored("incomes"))).toEqual(["i", "j"]);
  });

  it("the read that comes with a save shows what the phone wrote in every list, and nothing of this device's is lost", async () => {
    const pc = await open([{ id: "a", n: 1 }], { incomes: [{ id: "i" }], other: [{ id: "o" }] });
    const incomes = renderHook(() => useWorkspaceSetting<Row[]>("incomes", []), { wrapper });
    const other = renderHook(() => useWorkspaceSetting<Row[]>("other", []), { wrapper });
    fs.state.readMs = 1000;
    phone(add({ id: "salary" }), "incomes");
    phone(add({ id: "phone" }), "other");
    pc.change(add({ id: "pc" }));
    // Changed while the account's copy is on its way: its own save comes after.
    await pass(1200);
    act(() => other.result.current[1](add({ id: "here" })));
    await pass(600);
    expect(ids(incomes.result.current[0])).toEqual(["i", "salary"]);
    expect(ids(other.result.current[0])).toContain("here");
    await pass(3000);
    expect(ids(other.result.current[0])).toEqual(["o", "phone", "here"]);
    expect(ids(stored("other"))).toEqual(["o", "phone", "here"]);
    expect(calls.reads).toBe(2);
  });

  it("the list read again while a change waits shows the change, beside what the phone wrote", async () => {
    const pc = await open();
    pc.change(add({ id: "pc" }));
    phone(add({ id: "phone" }));
    vi.setSystemTime(Date.now() + 5000);
    await act(async () => {
      void client.invalidateQueries({ queryKey: ["workspace", "u1"] });
      await vi.advanceTimersByTimeAsync(100);
    });
    expect(ids(pc.shown())).toEqual(["a", "phone", "pc"]);
    await settled();
    expect(ids(stored())).toEqual(["a", "phone", "pc"]);
  });
});

describe("a change made before the account's copy has come", () => {
  it("sends nothing but itself: this device's old copy of another list does not go over the account's", async () => {
    fs.reset({ "users/u1": { id: "u1", workspace: { [KEY]: [{ id: "a" }], incomes: [{ id: "i" }, { id: "phone" }] } } });
    calls.reads = 0;
    calls.writes = [];
    localStorage.setItem("incomes", JSON.stringify([{ id: "i" }]));
    const pc = renderHook(() => ({ lines: useWorkspaceSetting<Row[]>(KEY, []), incomes: useWorkspaceSetting<Row[]>("incomes", []) }), { wrapper });
    act(() => pc.result.current.lines[1](add({ id: "pc" })));
    await settled();
    expect(ids(stored("incomes"))).toEqual(["i", "phone"]);
    expect(ids(pc.result.current.incomes[0])).toEqual(["i", "phone"]);
    expect(ids(stored())).toEqual(["a", "pc"]);
    expect(calls.writes).toHaveLength(1);
  });
});

describe("the account's copy that does not come in time", () => {
  it.each([
    ["no answer", () => void (fs.state.readMs = 60_000)],
    ["no document", () => void fs.state.server.delete("users/u1")],
  ])("%s: nothing leaves the screen, nothing goes whole, and it is asked again", async (_what, silent) => {
    const pc = await open([{ id: "a", n: 1 }], { incomes: [{ id: "i" }] });
    const incomes = renderHook(() => useWorkspaceSetting<Row[]>("incomes", []), { wrapper });
    phone(add({ id: "phone" }));
    const document = fs.state.server.get("users/u1")!;
    silent();
    pc.change(add({ id: "pc" }));
    await pass(ACCOUNT_COPY_MS + 2000);
    expect(ids(pc.shown())).toEqual(["a", "pc"]);
    expect(ids(incomes.result.current[0])).toEqual(["i"]);
    expect(calls.writes).toEqual([]);

    fs.state.readMs = 1;
    fs.state.server.set("users/u1", document);
    await pass(ASK_AGAIN_MS * 8);
    expect(ids(stored())).toEqual(["a", "phone", "pc"]);
    expect(ids(stored("incomes"))).toEqual(["i"]);
  });
});

describe("when the account cannot be asked", () => {
  const late = () => JSON.parse(localStorage.getItem(LATE_KEY) ?? "null");
  /** The app shut and opened again: nothing of its memory is left, only the disk's. */
  const reopen = async () => {
    cleanup();
    resetWorkspaceDeviceCache();
    vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const hook = renderHook(() => useWorkspaceSetting<Row[]>(KEY, []), { wrapper });
    await pass(50);
    return { ...hook, shown: () => hook.result.current[0], change: (next: (list: Row[]) => Row[]) => act(() => hook.result.current[1](next)) };
  };

  it("offline: nothing goes until the connection is back, then the change alone, beside the phone's", async () => {
    const pc = await open([{ id: "a", n: 1 }, { id: "b" }]);
    act(() => fs.signal(false));
    pc.change(add({ id: "pc" }));
    pc.change(put({ id: "a", n: 7 }));
    await pass(60_000);
    expect(calls).toEqual({ reads: 0, writes: [] });
    expect(ids(pc.shown())).toEqual(["a", "b", "pc"]);
    phone((list) => [...drop("b")(list), { id: "phone" }]);
    act(() => fs.signal(true));
    await settled();
    expect(stored()).toEqual([{ id: "a", n: 7 }, { id: "phone" }, { id: "pc" }]);
    expect(pc.shown()).toEqual(stored());
    expect(calls).toMatchObject({ reads: 1, writes: [expect.anything()] });
    expect(late()).toBeNull();
  });

  it("offline and the app closed: on screen when it opens again, connection or not, and sent beside the phone's", async () => {
    const pc = await open([{ id: "a", n: 1 }, { id: "b" }]);
    act(() => fs.signal(false));
    pc.change((list) => [...drop("b")(list), { id: "pc" }]);
    act(() => void window.dispatchEvent(new Event("pagehide")));
    hide();
    expect(calls.writes).toEqual([]);
    phone(add({ id: "phone" }));

    const still = await reopen();
    expect(ids(still.shown())).toEqual(["a", "pc"]);
    still.change(add({ id: "second" }));
    await pass(5000);
    expect(calls.writes).toEqual([]);

    const back = await reopen();
    expect(ids(back.shown())).toEqual(["a", "pc", "second"]);
    act(() => fs.signal(true));
    await settled();
    expect(ids(stored())).toEqual(["a", "phone", "pc", "second"]);
    expect(back.shown()).toEqual(stored());
    expect(calls.writes).toHaveLength(1);
    expect(late()).toBeNull();

    // Said once: what the phone deletes afterwards does not come back.
    phone(drop("pc"));
    const last = await reopen();
    await settled();
    expect(ids(last.shown())).toEqual(["a", "phone", "second"]);
    expect(calls.writes).toHaveLength(1);
  });

  it("opened with a connection: the change of last time goes by itself", async () => {
    const pc = await open();
    act(() => fs.signal(false));
    pc.change(add({ id: "pc" }));
    await pass(1000);
    phone(add({ id: "phone" }));
    act(() => fs.signal(true));
    const back = await reopen();
    await settled();
    expect(ids(stored())).toEqual(["a", "phone", "pc"]);
    expect(back.shown()).toEqual(stored());
  });

  it("the read fails, though the browser says there is a connection: asked again by itself, and hidden meanwhile it does not go whole", async () => {
    const pc = await open();
    fs.signal(false);
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
    pc.change(add({ id: "pc" }));
    await pass(1000);
    expect(calls).toEqual({ reads: 1, writes: [] });
    hide();
    expect(calls.writes).toEqual([]);
    phone(add({ id: "phone" }));
    fs.state.online = true;
    await pass(ASK_AGAIN_MS + 1000);
    expect(ids(stored())).toEqual(["a", "phone", "pc"]);
    expect(calls).toMatchObject({ reads: 2, writes: [expect.anything()] });
  });

  it("a slow answer is waited for", async () => {
    const pc = await open();
    fs.state.readMs = 8000;
    phone(add({ id: "phone" }));
    pc.change(add({ id: "pc" }));
    await pass(9000);
    expect(ids(stored())).toEqual(["a", "phone", "pc"]);
    expect(calls.reads).toBe(1);
  });

  it("a plain value after it: that one is the answer, and it waits in Firestore's queue as ever", async () => {
    const pc = await open();
    act(() => fs.signal(false));
    pc.change(add({ id: "pc" }));
    pc.change([{ id: "only" }]);
    await pass(1000);
    expect(calls.writes).toEqual([[{ id: "only" }]]);
    expect(late()).toBeNull();
  });

  it("no room on the device to keep it: the whole value goes to Firestore's queue", async () => {
    const pc = await open();
    act(() => fs.signal(false));
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("full");
    });
    pc.change(add({ id: "pc" }));
    await pass(1000);
    expect(calls.writes).toEqual([[{ id: "a", n: 1 }, { id: "pc" }]]);
  });

  it.each([
    ["before the read", 100],
    ["during the read", 900],
  ])("the page is hidden %s: sent that moment, whole, and only once", async (_when, ms) => {
    const pc = await open();
    fs.state.readMs = 1000;
    pc.change(add({ id: "pc" }));
    await pass(ms);
    expect(calls.writes).toEqual([]);
    hide();
    expect(calls.writes).toEqual([[{ id: "a", n: 1 }, { id: "pc" }]]);
    await pass(5000);
    expect(calls.writes).toHaveLength(1);
    expect(ids(stored())).toEqual(["a", "pc"]);
  });

  it("the screen left: sent at once, still on the account's own copy", async () => {
    const pc = await open();
    phone(add({ id: "phone" }));
    pc.change(add({ id: "pc" }));
    pc.unmount();
    await pass(50);
    expect(ids(stored())).toEqual(["a", "phone", "pc"]);
  });

  it("the page closed just after its screen was left: nothing waits for the read", async () => {
    const pc = await open();
    fs.state.readMs = 1000;
    pc.change(add({ id: "pc" }));
    pc.unmount();
    act(() => void window.dispatchEvent(new Event("pagehide")));
    expect(calls.writes).toHaveLength(1);
  });

  it("nothing stored under the key yet: this device's own list goes up whole", async () => {
    localStorage.setItem(KEY, JSON.stringify([{ id: "mine" }]));
    fs.reset({ "users/u1": { id: "u1" } });
    fs.state.readMs = 1;
    const hook = renderHook(() => useWorkspaceSetting<Row[]>(KEY, []), { wrapper });
    act(() => hook.result.current[1](add({ id: "new" })));
    await settled();
    expect(ids(stored())).toEqual(["mine", "new"]);
  });

  it("something stored that is no list: replaced by this device's", async () => {
    const pc = await open();
    fs.elsewhere({ "users/u1": { workspace: { [KEY]: "nonsense" } } });
    pc.change(add({ id: "pc" }));
    await settled();
    expect(ids(stored())).toEqual(["a", "pc"]);
  });
});

describe("a write the account refuses", () => {
  it("is said, and the change goes with the next one, on the account's copy of then", async () => {
    const pc = await open();
    fs.state.refuse = () => true;
    pc.change(add({ id: "one" }));
    await settled();
    expect(toast.error).toHaveBeenCalledTimes(1);
    expect(ids(pc.shown())).toEqual(["a", "one"]);
    expect(ids(stored())).toEqual(["a"]);

    fs.state.refuse = undefined;
    phone(add({ id: "phone" }));
    pc.change(add({ id: "two" }));
    await settled();
    expect(ids(stored())).toEqual(["a", "phone", "one", "two"]);
    expect(pc.shown()).toEqual(stored());

    // Taken now: the next change is alone again.
    phone(drop("one"));
    pc.change(add({ id: "three" }));
    await settled();
    expect(ids(stored())).toEqual(["a", "phone", "two", "three"]);
  });

  it("refused while another change waits: both go", async () => {
    const pc = await open();
    fs.state.ackMs = 500;
    fs.state.refuse = () => calls.writes.length < 2;
    pc.change(add({ id: "one" }));
    await pass(750);
    pc.change(add({ id: "two" }));
    await pass(4000);
    expect(ids(stored())).toEqual(["a", "one", "two"]);
  });
});

describe("a plain value", () => {
  it("replaces what is there, with no read", async () => {
    const pc = await open();
    phone(add({ id: "phone" }));
    pc.change([{ id: "only" }]);
    await settled();
    expect(calls).toEqual({ reads: 0, writes: [[{ id: "only" }]] });
  });

  it("with functions around it, still no read: what is on screen goes", async () => {
    const pc = await open();
    phone(add({ id: "phone" }));
    pc.change(add({ id: "lost" }));
    pc.change([{ id: "only" }]);
    pc.change(add({ id: "after" }));
    await settled();
    expect(calls).toEqual({ reads: 0, writes: [[{ id: "only" }, { id: "after" }]] });
  });
});

describe("another account, or the demo's made again", () => {
  it("nothing waiting is written, nor kept on the device, once someone else has signed in", async () => {
    const pc = await open();
    claimDevice("u1");
    fs.state.readMs = 500;
    phone(add({ id: "phone" }));
    pc.change(add({ id: "mine" }));
    await pass(800);
    claimDevice("u2");
    expect(localStorage.getItem(KEY)).toBeNull();
    await pass(3000);
    expect(calls.writes).toEqual([]);
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it.each([
    ["at once", 0],
    ["during the read", 900],
  ])("an edit, and «Αποσύνδεση» %s: the account has it, the device keeps nothing", async (_when, ms) => {
    const pc = await open([{ id: "a", n: 1 }], { [CHECK_INS_KEY]: [] });
    claimDevice("u1");
    const cards = renderHook(() => useWorkspaceSetting<Row[]>(ACCOUNTS_KEY, []), { wrapper });
    const readings = renderHook(() => useWorkspaceSetting<Row[]>(CHECK_INS_KEY, []), { wrapper });
    const signOut = renderHook(useSignOut).result.current;
    fs.state.readMs = 2000;
    act(() => cards.result.current[1](add({ id: "card" })));
    act(() => readings.result.current[1](add({ id: "reading" })));
    pc.change(add({ id: "pc" }));
    await pass(ms);
    expect(calls.writes).toEqual([]);
    expect(localStorage.getItem(ACCOUNTS_KEY)).not.toBeNull();

    const gone = signOut();
    expect(calls.writes).toHaveLength(3);
    await pass(100);
    await gone;
    cards.unmount();
    readings.unmount();
    pc.unmount();
    await pass(ACCOUNT_COPY_MS + 2000);

    expect(left.for).toEqual(["/"]);
    expect([ids(stored()), ids(stored(ACCOUNTS_KEY)), ids(stored(CHECK_INS_KEY))]).toEqual([["a", "pc"], ["card"], ["reading"]]);
    expect(calls.writes).toHaveLength(3);
    for (const key of [KEY, ACCOUNTS_KEY, CHECK_INS_KEY]) expect(localStorage.getItem(key)).toBeNull();
    expect(toast.error).not.toHaveBeenCalled();
  });

  // As deleting the account leaves the device (`accountDeletion`), with no flush: there is no account to send to.
  it.each([
    ["the pause", 100],
    ["the read", 900],
  ])("the device forgets the account during %s: a late answer writes nothing, here or there", async (_when, ms) => {
    const pc = await open();
    claimDevice("u1");
    phone(add({ id: "phone" }));
    fs.state.readMs = 1000;
    pc.change(add({ id: "pc" }));
    await pass(ms);
    forgetAccountStorage();
    await pass(ACCOUNT_COPY_MS + 2000);
    expect(calls.writes).toEqual([]);
    expect(localStorage.getItem(KEY)).toBeNull();
    expect(ids(stored())).toEqual(["a", "phone"]);
  });

  it("made again during the read: the old one's change is dropped", async () => {
    const pc = await open();
    fs.state.readMs = 500;
    pc.change(add({ id: "old" }));
    await pass(800);
    resetWorkspaceDeviceCache();
    await pass(3000);
    expect(calls.writes).toEqual([]);
  });
});

it("the workspace is read once for all its keys, however many are only shown", async () => {
  await open();
  renderHook(() => [useWorkspace(), useWorkspaceSetting("planner-horizon", 1), useWorkspaceSetting("incomes", [])], { wrapper });
  await settled();
  expect(calls).toEqual({ reads: 0, writes: [] });
});

describe("a change that has waited, and the app put away before the account answers", () => {
  const offlineChange = async () => {
    const pc = await open();
    act(() => fs.signal(false));
    pc.change(add({ id: "pc" }));
    await pass(1000);
    phone(add({ id: "phone" }));
    fs.state.readMs = 500;
  };

  it("the connection just back: the phone's entry stays, and the change goes when the app is in front again", async () => {
    await offlineChange();
    act(() => fs.signal(true));
    await pass(200);
    hide();
    await pass(5000);
    expect(ids(stored())).toEqual(["a", "phone", "pc"]);
  });

  it("opened again days later: the phone's entry stays", async () => {
    await offlineChange();
    cleanup();
    resetWorkspaceDeviceCache();
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    vi.setSystemTime(Date.now() + 3 * 24 * 60 * 60_000);
    act(() => fs.signal(true));
    // A page just opened takes the device for online.
    onlineManager.setOnline(true);
    renderHook(() => useWorkspaceSetting<Row[]>(KEY, []), { wrapper });
    await pass(0);
    hide();
    await pass(5000);
    expect(ids(stored())).toEqual(["a", "phone", "pc"]);
  });
});

describe("what is on screen after a save", () => {
  const again = (ms: number) =>
    act(async () => {
      void client.invalidateQueries({ queryKey: ["workspace", "u1"] });
      await vi.advanceTimersByTimeAsync(ms);
    });

  it("read again within two seconds of the read before it: the saved entry stays", async () => {
    const pc = await open();
    await pass(2100);
    await again(20);
    pc.change(add({ id: "pc" }));
    await pass(900);
    await again(100);
    expect([ids(pc.shown()), ids(stored())]).toEqual([["a", "pc"], ["a", "pc"]]);
  });

  it("the disk full, another list's copy asked before it and here after: not the disk's old one", async () => {
    localStorage.setItem(KEY, JSON.stringify([{ id: "old" }]));
    const pc = await open([{ id: "a" }], { incomes: [{ id: "i" }] });
    const incomes = renderHook(() => useWorkspaceSetting<Row[]>("incomes", []), { wrapper });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("full");
    });
    act(() => incomes.result.current[1](add({ id: "j" })));
    await pass(600);
    fs.state.readMs = 1000;
    pc.change([{ id: "a" }, { id: "b" }]);
    await pass(3000);
    expect([ids(pc.shown()), ids(stored())]).toEqual([["a", "b"], ["a", "b"]]);
  });
});
