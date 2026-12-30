// A small Firestore that keeps its queue as the real one does: a write is applied on the device at once and answered only by the
// server, a queued document has no `updatedAt` yet (so the changes query does not find it), and the rules refuse a batch that
// names a missing document. For `vi.mock` of `firebase/firestoreApi` (`fs.api`) and `lib/localStore` (`fs.localStore`).

export type Data = Record<string, unknown>;
type Op = { kind: "set" | "update" | "delete"; path: string; data?: [string[], unknown][] | Data };
type Filter = { field: string; op: string; value: unknown };

const TIME = Symbol("serverTimestamp");
const DELETE = Symbol("deleteField");
class FieldPath {
  segments: string[];
  constructor(...segments: string[]) {
    this.segments = segments;
  }
}
class Timestamp {
  static fromMillis = (ms: number) => new Date(ms);
}
const state = {
  server: new Map<string, Data>(),
  /** What the device last heard from the server. */
  cache: new Map<string, Data>(),
  /** On the disk: outlives the app. */
  queue: [] as { ops: Op[]; answer: (error?: Error) => void }[],
  online: true,
  refused: [] as string[],
  commits: [] as string[][],
  sending: false,
  ids: 0,
  disk: new Map<string, unknown>(),
  /** How long the server takes to answer one batch. */
  ackMs: 2,
  /** How long it takes to answer a read that will have no other answer than its own (`getDocFromServer`). */
  readMs: 1,
  /** A batch the rules refuse besides, by what it names. */
  refuse: undefined as ((ops: string[]) => boolean) | undefined,
};
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const apply = (into: Map<string, Data>, ops: Op[], now: Date | null) => {
  const value = (v: unknown) => (v === TIME ? now : v);
  for (const op of ops) {
    if (op.kind === "delete") into.delete(op.path);
    else if (op.kind === "set") into.set(op.path, Object.fromEntries(Object.entries(op.data as Data).map(([k, v]) => [k, value(v)])));
    else if (into.has(op.path)) {
      const next = structuredClone(into.get(op.path)!);
      for (const [segments, v] of op.data as [string[], unknown][]) {
        let at = next;
        for (const s of segments.slice(0, -1)) at = (at[s] ??= {}) as Data;
        const last = segments[segments.length - 1];
        if (v === DELETE) delete at[last];
        else at[last] = value(v);
      }
      into.set(op.path, next);
    }
  }
};
/** The device's view: what it last heard, with the queue on top. */
const view = () => {
  const seen = structuredClone(state.cache);
  for (const { ops } of state.queue) apply(seen, ops, null);
  return seen;
};
const send = async () => {
  if (state.sending) return;
  state.sending = true;
  while (state.online && state.queue.length > 0) {
    await wait(state.ackMs);
    if (!state.online || state.queue.length === 0) break;
    const { ops, answer } = state.queue[0];
    const missing = ops.find((op) => op.kind !== "set" && !state.server.has(op.path));
    state.queue.shift();
    const names = ops.map((op) => `${op.kind} ${op.path}`);
    if (missing || state.refuse?.(names)) {
      state.refused.push(missing ? `${missing.kind} ${missing.path}` : names[0]);
      answer(Object.assign(new Error("PERMISSION_DENIED"), { code: "permission-denied" }));
    } else {
      apply(state.server, ops, new Date());
      apply(state.cache, ops, new Date());
      state.commits.push(names);
      answer();
    }
  }
  state.sending = false;
};
const commit = (ops: Op[]) =>
  new Promise<void>((resolve, reject) => {
    state.queue.push({ ops, answer: (error) => (error ? reject(error) : resolve()) });
    void send();
  });
const pairs = (args: unknown[]): [string[], unknown][] =>
  args.length === 1
    ? Object.entries(args[0] as Data).map(([k, v]) => [k.split("."), v])
    : Array.from({ length: args.length / 2 }, (_, i) => [(args[i * 2] as FieldPath).segments, args[i * 2 + 1]]);
const inTime: Record<string, (at: Date, value: Date) => boolean> = { ">": (at, value) => at > value, ">=": (at, value) => at >= value, "<": (at, value) => at < value };
const matches = (data: Data, filters: Filter[]) =>
  filters.every(({ field, op, value }) => (op === "==" ? data[field] === value : data[field] instanceof Date && inTime[op](data[field] as Date, value as Date)));
type Ref = { path: string; id: string; parent: { id: string } };
const ref = (path: string): Ref => ({ path, id: path.split("/").pop()!, parent: { id: path.split("/")[0] } });
const snapOf = (path: string, data: Data | undefined, fromCache: boolean) => ({
  id: path.split("/").pop()!,
  ref: ref(path),
  exists: () => !!data,
  data: () => data && structuredClone(data),
  metadata: { fromCache, hasPendingWrites: state.queue.some(({ ops }) => ops.some((op) => op.path === path)) },
});
const find = (name: string, filters: Filter[], fromCache: boolean) => {
  const docs = [...view()].filter(([path, data]) => path.startsWith(`${name}/`) && matches(data, filters)).map(([path, data]) => snapOf(path, data, fromCache));
  return { docs, size: docs.length, empty: docs.length === 0, metadata: { fromCache } };
};
type Q = { name: string; filters: Filter[] };
const api = {
  Timestamp,
  FieldPath,
  serverTimestamp: () => TIME,
  deleteField: () => DELETE,
  collection: (_db: unknown, name: string): Q => ({ name, filters: [] }),
  doc: (at: Q | object, name?: string, id?: string) => ref(name ? `${name}/${id}` : `${(at as Q).name}/new-${(at as Q).name}-${++state.ids}`),
  where: (field: string, op: string, value: unknown): Filter => ({ field, op, value }),
  query: (q: Q, ...filters: Filter[]): Q => ({ name: q.name, filters }),
  getDoc: async ({ path }: Ref) => {
    await wait(1);
    if (state.online) {
      const data = state.server.get(path);
      if (data) state.cache.set(path, structuredClone(data));
      else state.cache.delete(path);
    }
    const data = view().get(path);
    if (!data && !state.online) throw Object.assign(new Error("client is offline"), { code: "unavailable" });
    return snapOf(path, data, !state.online);
  },
  getDocFromServer: async (at: Ref) => {
    // What the server holds as it answers, with what the device has queued by then on top.
    await wait(state.readMs);
    if (!state.online) throw Object.assign(new Error("client is offline"), { code: "unavailable" });
    return api.getDoc(at);
  },
  getDocs: async ({ name, filters }: Q) => {
    await wait(1);
    if (state.online) for (const [path, data] of state.server) if (path.startsWith(`${name}/`) && matches(data, filters)) state.cache.set(path, structuredClone(data));
    return find(name, filters, !state.online);
  },
  getCountFromServer: async ({ name, filters }: Q) => {
    await wait(1);
    if (!state.online) throw Object.assign(new Error("client is offline"), { code: "unavailable" });
    const count = [...state.server].filter(([path, data]) => path.startsWith(`${name}/`) && matches(data, filters)).length;
    return { data: () => ({ count }) };
  },
  waitForPendingWrites: async () => {
    while (state.queue.length > 0) await wait(1);
  },
  getDocsFromCache: async ({ name, filters }: Q) => find(name, filters, true),
  setDoc: ({ path }: Ref, data: Data) => commit([{ kind: "set", path, data }]),
  updateDoc: ({ path }: Ref, ...rest: unknown[]) => commit([{ kind: "update", path, data: pairs(rest) }]),
  deleteDoc: ({ path }: Ref) => commit([{ kind: "delete", path }]),
  writeBatch: () => {
    const ops: Op[] = [];
    return {
      set: ({ path }: Ref, data: Data) => ops.push({ kind: "set", path, data }),
      update: ({ path }: Ref, ...rest: unknown[]) => ops.push({ kind: "update", path, data: pairs(rest) }),
      delete: ({ path }: Ref) => ops.push({ kind: "delete", path }),
      commit: () => commit(ops),
    };
  },
};

/** The device's own store (`lib/localStore`), on the same disk. */
const localStore = {
  localGet: async (key: string) => structuredClone(state.disk.get(key)),
  localSet: async (key: string, value: unknown) => void state.disk.set(key, structuredClone(value)),
  localDelete: async (key: string) => void state.disk.delete(key),
  localDeletePrefix: async (prefix: string) => [...state.disk.keys()].filter((k) => k.startsWith(prefix)).forEach((k) => state.disk.delete(k)),
};

/** A server holding `seed`, and a device that has heard nothing yet. */
const reset = (seed: Record<string, Data>) =>
  Object.assign(state, { server: new Map(Object.entries(structuredClone(seed))), cache: new Map(), queue: [], online: true, refused: [], commits: [], ids: 0, disk: new Map(), ackMs: 2, readMs: 1, refuse: undefined, sending: false });

/** The connection drops or returns, as the browser tells the app. */
const signal = (online: boolean) => {
  state.online = online;
  window.dispatchEvent(new Event(online ? "online" : "offline"));
  if (online) void send();
};

/** What another device did, answered by the server: documents written (over what was there), or deleted (`null`) with their entry in the log. */
const elsewhere = (changes: Record<string, Data | null>) => {
  const now = new Date();
  for (const [path, data] of Object.entries(changes)) {
    if (data) state.server.set(path, { ...state.server.get(path), ...structuredClone(data), updatedAt: now });
    else if (state.server.delete(path)) {
      const user = state.server.get("users/u1")!;
      user.syncDeletes = { ...(user.syncDeletes as Data | undefined), [path.replace("/", "__")]: now };
    }
  }
};

export const fs = { state, api, localStore, send, reset, signal, elsewhere };
