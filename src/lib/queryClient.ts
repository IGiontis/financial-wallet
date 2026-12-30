import { keepUnchanged } from "./keepUnchanged";
import { installQueryAutoRetry } from "./queryAutoRetry";
import { installRefreshOnReturn } from "./refreshOnReturn";
import { MutationCache, QueryCache, QueryClient } from "@tanstack/react-query";
import { reportAppError } from "./errorReport";
import { OfflineActionError } from "../shared/utils/offlinePolicy";

// Firestore bills per document read and the app runs on the free tier. Every mutation updates the queries it affects, so
// all a refetch can pick up is a change made on *another* device. Most bring none: `keepUnchanged` then leaves every figure as it is.

export const queryClient = new QueryClient({
  // A list the server refused, a save that did not go through: the reader sees the app's own words, we hear of it too.
  queryCache: new QueryCache({ onError: reportAppError }),
  mutationCache: new MutationCache({ onError: reportAppError }),
  defaultOptions: {
    queries: {
      // Data stays fresh for 5 minutes. Navigating between pages inside that
      // window reuses the cache instead of re-reading the whole collection.
      staleTime: 1000 * 60 * 5,

      // How long inactive data stays in cache (30 minutes)
      gcTime: 1000 * 60 * 30,

      // Retrying a genuinely failing query (bad rules, offline) just multiplies
      // the read count, so keep it to a single retry.
      retry: 1,
      retryDelay: (attemptIndex) => Math.min(1000 * 2 ** attemptIndex, 30000),

      structuralSharing: keepUnchanged,

      // Its own would ask on every alt-tab, and under a half-filled form: `refreshOnReturn` does it, with a gap between two asks.
      refetchOnWindowFocus: false,
      refetchOnMount: true,
      refetchOnReconnect: true,
    },
    mutations: {
      // Once more, but not what the app itself refuses with no connection: that goes back on screen at once.
      retry: (failures, error) => failures < 1 && !(error instanceof OfflineActionError),
      // Offline too: Firestore keeps the write on the disk, while one held back here is lost when the app closes.
      networkMode: "always",
    },
  },
});

// A load that failed is tried again on its own — see `queryAutoRetry`.
installQueryAutoRetry(queryClient);
// What another device wrote while the app was away — see `refreshOnReturn`.
installRefreshOnReturn(queryClient);
