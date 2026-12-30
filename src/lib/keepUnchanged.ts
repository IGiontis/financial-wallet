// What a query holds after it is read again: everything that came back the same keeps its identity, so no figure is worked out
// again for it. TanStack's own (`replaceEqualDeep`) takes every Date for a new one, and goes by place, so one row more at the
// top of a list makes every row below it new.

const isPlain = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype;
const idOf = (row: unknown) => (isPlain(row) && typeof row.id === "string" ? row.id : undefined);

/** `now`, with `before` in place of whatever is equal to it. Rows with an `id` are matched by it, wherever they stand. Neither is changed. */
export function keepUnchanged(before: unknown, now: unknown): unknown {
  if (Object.is(before, now)) return before;
  if (before instanceof Date && now instanceof Date) return Object.is(before.getTime(), now.getTime()) ? before : now;
  if (Array.isArray(before) && Array.isArray(now)) {
    const byId = new Map(before.map((row) => [idOf(row), row]));
    const kept = now.map((row, place) => {
      const id = idOf(row);
      return keepUnchanged(id === undefined ? before[place] : byId.get(id), row);
    });
    return kept.length === before.length && kept.every((row, place) => Object.is(row, before[place])) ? before : kept;
  }
  if (isPlain(before) && isPlain(now)) {
    const fields = Object.keys(now);
    const kept = Object.fromEntries(fields.map((field) => [field, keepUnchanged(before[field], now[field])]));
    return fields.length === Object.keys(before).length && fields.every((field) => field in before && Object.is(kept[field], before[field])) ? before : kept;
  }
  return now;
}
