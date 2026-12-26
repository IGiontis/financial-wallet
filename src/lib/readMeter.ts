import { isDemo } from "../demo/demoMode";

// In development, counts what every server answer costs, by name: `window.__reads` and the console. Firestore bills each
// document returned, and an empty answer as one; answers from the device's cache are free and not counted.

type Tally = Record<string, { queries: number; docs: number }>;

const tally: Tally = {};

export function meterRead(label: string, docs: number, fromCache: boolean) {
  if (!import.meta.env.DEV || fromCache || isDemo()) return;
  const row = (tally[label] ??= { queries: 0, docs: 0 });
  row.queries += 1;
  // An empty answer is still billed as one read.
  row.docs += Math.max(docs, 1);
  if (typeof window !== "undefined") {
    (window as unknown as { __reads?: Tally }).__reads = tally;
    if (import.meta.env.MODE !== "test") console.debug(`[reads] ${label}: ${Math.max(docs, 1)} (total ${totalReads()})`);
  }
}

export function totalReads(): number {
  return Object.values(tally).reduce((sum, row) => sum + row.docs, 0);
}
