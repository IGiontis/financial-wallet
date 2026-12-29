// What a screen did to a list of ids, or to a map, as a change for whatever is stored by now: two devices may have changed it
// since this one read it (`useWorkspaceSetting`).

/** Takes out the ids that left between `from` and `to`, adds the ones that came, leaves the rest as stored. */
export const idsChange =
  (from: readonly string[], to: readonly string[]) =>
  (stored: unknown): string[] => {
    const kept = (Array.isArray(stored) ? stored : []).filter((id): id is string => typeof id === "string" && (to.includes(id) || !from.includes(id)));
    return [...kept, ...to.filter((id) => !from.includes(id) && !kept.includes(id))];
  };

/** The same for a map: the entries given another value, or taken out, between `from` and `to`. */
export const entriesChange =
  <V>(from: Readonly<Record<string, V>>, to: Readonly<Record<string, V>>) =>
  (stored: Record<string, V>): Record<string, V> => ({
    ...Object.fromEntries(Object.entries(stored).filter(([key]) => key in to || !(key in from))),
    ...Object.fromEntries(Object.entries(to).filter(([key, value]) => from[key] !== value)),
  });
