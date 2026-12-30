import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The one door between the app and Firestore: the real thing for a signed-in user, the page's own copy in the demo, and
// shut to saves while an account is being deleted.

const demo = vi.hoisted(() => ({ on: false }));
vi.mock("../demo/demoMode", async (original) => ({ ...(await original<object>()), isDemo: () => demo.on }));

const batch = vi.hoisted(() => ({ set: vi.fn(), update: vi.fn(), delete: vi.fn(), commit: vi.fn(async () => {}) }));
const sdk = vi.hoisted(() => {
  const names = ["collection", "doc", "query", "where", "getDoc", "getDocs", "getCountFromServer", "getDocsFromServer", "getDocFromServer", "getDocsFromCache"] as const;
  const later = ["waitForPendingWrites", "terminate", "clearIndexedDbPersistence", "setDoc", "addDoc", "updateDoc", "deleteDoc"] as const;
  return { names, later, calls: {} as Record<string, ReturnType<typeof vi.fn>> };
});
vi.mock("firebase/firestore", async (original) => {
  for (const name of sdk.names) sdk.calls[name] = vi.fn(() => `real ${name}`);
  for (const name of sdk.later) sdk.calls[name] = vi.fn(async () => `real ${name}`);
  sdk.calls.writeBatch = vi.fn(() => ({ ...batch }));
  return { ...(await original<object>()), ...sdk.calls };
});

import * as api from "./firestoreApi";
import { ACCOUNT_DELETING, beginAccountDeletion, endAccountDeletion } from "./deletionGate";
import { memoryCollection, resetMemoryFirestore } from "../demo/memoryFirestore";

type AnyCall = (...args: unknown[]) => unknown;
const call = (name: string) => (api as unknown as Record<string, AnyCall>)[name];
const db = {} as never;
const ref = {} as never;

beforeEach(() => {
  demo.on = false;
  resetMemoryFirestore({ bills: { a: { userId: "me", amount: 80 }, b: { userId: "me", amount: 20 } } });
  for (const fn of Object.values(sdk.calls)) fn.mockClear();
  for (const fn of Object.values(batch)) fn.mockReset();
});
afterEach(() => endAccountDeletion());

describe("signed in", () => {
  it.each([...sdk.names, ...sdk.later])("%s goes to Firestore with what it was given", async (name) => {
    await expect(Promise.resolve(call(name)("one", "two"))).resolves.toBe(`real ${name}`);
    expect(sdk.calls[name]).toHaveBeenCalledExactlyOnceWith("one", "two");
  });

  it("touches nothing of the demo's copy", async () => {
    await api.setDoc(ref, { amount: 1 });
    expect(memoryCollection("bills")).toMatchObject({ a: { amount: 80 }, b: { amount: 20 } });
  });
});

describe("in the demo", () => {
  beforeEach(() => {
    demo.on = true;
  });
  afterEach(() => {
    for (const [name, fn] of Object.entries(sdk.calls)) expect(fn, `${name} reached the real Firestore`).not.toHaveBeenCalled();
  });

  it("reads, writes and deletes stay on the page", async () => {
    const bills = api.collection(db, "bills");
    await api.updateDoc(api.doc(db, "bills", "a"), { amount: 95 });
    await api.deleteDoc(api.doc(db, "bills", "b"));
    const added = await api.addDoc(bills, { userId: "me", amount: 5 });
    await api.setDoc(api.doc(db, "bills", "c"), { userId: "other", amount: 7 });

    const mine = await api.getDocs(api.query(bills, api.where("userId", "==", "me")));
    expect(mine.docs.map((d) => d.data().amount).sort((x, y) => x - y)).toEqual([5, 95]);
    expect((await api.getDoc(added)).data()).toMatchObject({ amount: 5 });
    expect((await api.getDocsFromServer(bills)).size).toBe(3);
    expect((await api.getDocFromServer(api.doc(db, "bills", "b"))).exists()).toBe(false);
    expect((await api.getCountFromServer(bills)).data().count).toBe(3);
  });

  it("a batch lands on the page too, all of it at once", async () => {
    const changes = api.writeBatch(db);
    changes.update(api.doc(db, "bills", "a"), { amount: api.increment(1), note: api.deleteField(), at: api.serverTimestamp() });
    changes.set(api.doc(db, "bills", "c"), { amount: 3 });
    changes.delete(api.doc(db, "bills", "b"));
    expect(memoryCollection("bills")).toMatchObject({ a: { amount: 80 }, b: { amount: 20 } });
    await changes.commit();
    expect(Object.keys(memoryCollection("bills")).sort()).toEqual(["a", "c"]);
    expect(memoryCollection("bills").a).toMatchObject({ amount: 81, at: expect.any(Date) });
  });

  it("a field path built with «new» changes the one field it names", async () => {
    await api.setDoc(api.doc(db, "users", "me"), { settings: { a: 1, b: 2 } });
    await api.updateDoc(api.doc(db, "users", "me"), new api.FieldPath("settings", "a"), 9);
    expect(memoryCollection("users").me).toEqual({ settings: { a: 9, b: 2 } });
  });

  it("there is nothing to wait for or close", async () => {
    await expect(api.waitForPendingWrites(db)).resolves.toBeUndefined();
    await expect(api.terminate(db)).resolves.toBeUndefined();
    await expect(api.clearIndexedDbPersistence(db)).resolves.toBeUndefined();
  });
});

describe("while the account is being deleted", () => {
  beforeEach(() => beginAccountDeletion("me"));

  it.each(["setDoc", "addDoc", "updateDoc"])("%s is refused as a failed promise, and never leaves", async (name) => {
    let answer!: unknown;
    expect(() => (answer = call(name)(ref, { amount: 1 }))).not.toThrow();
    await expect(answer).rejects.toMatchObject({ code: ACCOUNT_DELETING });
    expect(sdk.calls[name]).not.toHaveBeenCalled();
  });

  it("deletes pass: they are the deletion", async () => {
    await api.deleteDoc(ref);
    expect(sdk.calls.deleteDoc).toHaveBeenCalledTimes(1);
  });

  it("a batch refuses to set or update, and deletes", async () => {
    const sweep = api.writeBatch(db);
    expect(() => sweep.set(ref, {})).toThrow(expect.objectContaining({ code: ACCOUNT_DELETING }));
    expect(() => sweep.update(ref, {})).toThrow(expect.objectContaining({ code: ACCOUNT_DELETING }));
    sweep.delete(ref);
    await sweep.commit();
    expect(batch.set).not.toHaveBeenCalled();
    expect(batch.update).not.toHaveBeenCalled();
    expect(batch.delete).toHaveBeenCalledTimes(1);
    expect(batch.commit).toHaveBeenCalledTimes(1);
  });

  it("a batch opened just before is refused as well", () => {
    endAccountDeletion();
    const open = api.writeBatch(db);
    open.set(ref, { amount: 1 });
    expect(batch.set).toHaveBeenCalledTimes(1);
    beginAccountDeletion("me");
    expect(() => open.set(ref, { amount: 2 })).toThrow();
    expect(batch.set).toHaveBeenCalledTimes(1);
  });

  it("once it is over, saves go through again", async () => {
    endAccountDeletion();
    await expect(api.setDoc(ref, { amount: 1 })).resolves.toBe("real setDoc");
  });
});
