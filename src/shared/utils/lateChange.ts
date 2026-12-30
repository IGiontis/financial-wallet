import { hashKey } from "@tanstack/react-query";

/** Exactly the same value; the order of an object's fields is not part of it, as the server hands them back in its own. */
export const same = (a: unknown, b: unknown) => hashKey([a]) === hashKey([b]);

/** How an entry made here joins the account's list, where joining is more than standing last in it. */
export type LateAdd = (list: unknown[], entry: unknown) => unknown[];

type Fields = Record<string, unknown>;
const isFields = (value: unknown): value is Fields => typeof value === "object" && value !== null && !Array.isArray(value);

/** What tells an entry from the others: its id, or the text itself. Undefined: a list of these cannot be changed entry by entry. */
const idOf = (entry: unknown): string | undefined => (typeof entry === "string" ? entry : isFields(entry) && typeof entry.id === "string" ? entry.id : undefined);

const byId = (list: unknown): Map<string, unknown> | undefined => {
  if (!Array.isArray(list)) return undefined;
  const entries = new Map<string, unknown>();
  for (const entry of list) {
    const id = idOf(entry);
    if (id === undefined) return undefined;
    entries.set(id, entry);
  }
  return entries;
};

/**
 * What this device changed, from `base` to `value`, made on the account's copy of now (`stored`): lists by the id of each entry,
 * maps by key. What it did not touch stays as the account has it; the same entry changed on both is this device's, unless it was
 * deleted there. Anything else has no parts to tell apart, and is this device's whole.
 */
export function laidOn(stored: unknown, base: unknown, value: unknown, add: LateAdd = (list, entry) => [...list, entry]): unknown {
  const [was, is, there] = [byId(base ?? []), byId(value), byId(stored)];
  if (was && is && there) {
    const kept = (stored as unknown[]).flatMap((entry) => {
      const id = idOf(entry)!;
      if (was.has(id) && !is.has(id)) return [];
      return is.has(id) && !same(is.get(id), was.get(id)) ? [is.get(id)] : [entry];
    });
    return [...is].filter(([id]) => !was.has(id) && !there.has(id)).reduce<unknown[]>((list, [, entry]) => add(list, entry), kept);
  }
  if (isFields(stored) && isFields(value) && isFields(base ?? {})) {
    const before = (base ?? {}) as Fields;
    const merged = { ...stored };
    for (const key of new Set([...Object.keys(before), ...Object.keys(value)])) {
      if (!(key in value)) delete merged[key];
      else if (!same(value[key], before[key]) && (key in stored || !(key in before))) merged[key] = value[key];
    }
    return merged;
  }
  return value;
}
