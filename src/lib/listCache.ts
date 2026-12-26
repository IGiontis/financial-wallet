import type { QueryClient, QueryKey } from "@tanstack/react-query";

// A save edits the cached list to match its write, and the list counts as fresh: `invalidateQueries` would read every
// document again, and marking it stale would only move that cost to the next screen.
// Every edit must be idempotent (upsert or remove by id, merge the same fields): it is applied before the write and after.

export type ListEdit<T> = (rows: T[]) => T[];

/** A list as it was before an optimistic edit, kept so a failed write can put it back. */
export interface ListSnapshot<T> {
  queryKey: QueryKey;
  previous: T[] | undefined;
}

/**
 * Applies an edit before its write has landed. A list that has never loaded is left alone: one row written into it
 * would pass for the whole history, loaded and fresh.
 */
export async function editList<T>(queryClient: QueryClient, queryKey: QueryKey, edit: ListEdit<T>): Promise<ListSnapshot<T>> {
  if (queryClient.getQueryData<T[]>(queryKey) === undefined) return { queryKey, previous: undefined };

  // An in-flight fetch would otherwise land on top of the optimistic row and
  // blink it away again.
  await queryClient.cancelQueries({ queryKey });
  const previous = queryClient.getQueryData<T[]>(queryKey);
  if (previous) queryClient.setQueryData<T[]>(queryKey, edit(previous));
  return { queryKey, previous };
}

/**
 * Puts a list back after a failed write, and asks the server: the snapshot can also undo a neighbouring save that
 * succeeded in the meantime.
 */
export function restoreList<T>(queryClient: QueryClient, snapshot: ListSnapshot<T> | undefined): void {
  if (!snapshot) return;
  if (snapshot.previous) queryClient.setQueryData(snapshot.queryKey, snapshot.previous);
  void queryClient.invalidateQueries({ queryKey: snapshot.queryKey });
}

/**
 * After a write has landed: the cache shows it and stays fresh. A list never loaded is refetched only if a screen is
 * showing it now; an in-flight first load is reused rather than cancelled and paid for twice.
 */
export function confirmList<T>(queryClient: QueryClient, queryKey: QueryKey, edit: ListEdit<T>): void {
  if (queryClient.getQueryData<T[]>(queryKey) !== undefined) {
    queryClient.setQueryData<T[]>(queryKey, (rows) => (rows ? edit(rows) : rows));
    return;
  }
  void queryClient.invalidateQueries({ queryKey, refetchType: "active" }, { cancelRefetch: false });
}

// ─── Idempotent edits ─────────────────────────────────────────────────────────

/** Adds the row, or replaces the one with its id — never a second copy. */
export const upsertById =
  <T extends { id: string }>(row: T): ListEdit<T> =>
  (rows) =>
    rows.some((r) => r.id === row.id) ? rows.map((r) => (r.id === row.id ? row : r)) : [...rows, row];

/** Drops every row the predicate matches. */
export const removeWhere =
  <T>(match: (row: T) => boolean): ListEdit<T> =>
  (rows) =>
    rows.filter((row) => !match(row));

/** Firestore's write drops undefined fields (`clean`), so a cached row drops them too, or the two would disagree about which keys exist. */
export const withoutUndefined = <T extends object>(obj: T): Partial<T> => Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined)) as Partial<T>;

/**
 * Applies an update to a cached row exactly as the data layer writes it (`forUpdate` in `firebase/firestore.ts`):
 * `undefined` = not touched by the form, stays; `null` = cleared, taken off the row; anything else replaces the value.
 */
export function mergeFields<T extends object>(row: T, changes: object): T {
  const next = { ...row } as Record<string, unknown>;
  for (const [field, value] of Object.entries(changes)) {
    if (value === undefined) continue;
    if (value === null) delete next[field];
    else next[field] = value;
  }
  return next as T;
}

/**
 * The same document ids for the optimistic row and the write: `onMutate` and `mutationFn` get the very same variables
 * object, so a retry overwrites its own first attempt instead of adding a duplicate.
 */
export function idsFor<V extends object, I>(store: WeakMap<V, I>, vars: V, make: () => I): I {
  let ids = store.get(vars);
  if (ids === undefined) {
    ids = make();
    store.set(vars, ids);
  }
  return ids;
}
