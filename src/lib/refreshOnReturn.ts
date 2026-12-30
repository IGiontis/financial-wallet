import type { Query, QueryClient } from "@tanstack/react-query";
import { isDemo } from "../demo/demoMode";
import { formsClosed } from "../shared/utils/formOpen";
import { ACCOUNT_LISTS } from "./accountLists";
import { askInFront } from "./askInFront";
import { savesAnswered } from "./savesAnswered";

/** The least time between two refreshes, however often the app is left and come back to. */
export const RETURN_GAP_MS = 2 * 60 * 1000;

const LISTS = new Set<unknown>(Object.values(ACCOUNT_LISTS));
const ofAccount = (query: Query) => LISTS.has(query.queryKey[0]);

/**
 * Back in the app, or back online: the account's lists on screen are asked for what another device changed, the rest as their page
 * opens. Never under a half-filled form or a save on its way: it waits for both, once, however many returns there are meanwhile.
 */
export function installRefreshOnReturn(client: QueryClient): () => void {
  let waiting = false;
  let stopped = false;

  const refresh = async () => {
    if (waiting || isDemo() || client.getQueryCache().findAll({ predicate: ofAccount }).length === 0) return;
    waiting = true;
    await formsClosed();
    while (client.isMutating() > 0) {
      await savesAnswered(client);
      await formsClosed();
    }
    waiting = false;
    // A list already being read is not read twice.
    if (!stopped) void client.invalidateQueries({ predicate: ofAccount, refetchType: "active" }, { cancelRefetch: false });
  };

  const stopAsking = askInFront(() => void refresh(), { intervalMs: 0, minGapMs: RETURN_GAP_MS });
  return () => {
    stopped = true;
    stopAsking();
  };
}
