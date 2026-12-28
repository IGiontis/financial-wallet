import { installQueryAutoRetry } from "./queryAutoRetry";
import { QueryClient } from "@tanstack/react-query";
import { OfflineActionError } from "../shared/utils/offlinePolicy";

// Firestore bills per document read and the app runs on the free tier. Every mutation updates the queries it affects, so
// all a refetch can pick up is a change made on *another* device.

export const queryClient = new QueryClient({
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

      // Alt-tabbing would re-read every collection; reconnect and mount (when stale) keep things current.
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
