/**
 * What the app refuses with no connection, and what it queues (additive entries, easy to enter again). These wait: a deletion,
 * judged against a screen that may be hours old, with nothing to undo it; a settings change, as a currency without a rate
 * would redraw every amount at 1:1; a batch, which would file twice what another device settled meanwhile.
 */
export type OfflineAction =
  /** Additive, and queued offline: a transaction, a payment, a goal. */
  | "entry"
  /** Destructive, and judged against a copy: waits for a connection. */
  | "delete"
  /** Changes what every other screen means: waits for a connection. */
  | "settings"
  /** Many records from one decision against a copy: waits for a connection. */
  | "bulk";

export function isLockedOffline(action: OfflineAction, online: boolean): boolean {
  if (online) return false;
  return action !== "entry";
}

/** Raised when something gets past a disabled control: a tab left open since before the connection dropped, a second window. */
export class OfflineActionError extends Error {
  readonly action: OfflineAction;

  constructor(action: OfflineAction) {
    super(`This action needs a connection: ${action}`);
    this.name = "OfflineActionError";
    this.action = action;
  }
}

/** The backstop, called from the data layer: a path nobody remembered to guard cannot quietly queue a deletion. */
export function requireConnection(action: Exclude<OfflineAction, "entry">, online: boolean = navigator.onLine): void {
  if (isLockedOffline(action, online)) throw new OfflineActionError(action);
}
