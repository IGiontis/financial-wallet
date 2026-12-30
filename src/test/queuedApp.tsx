import { act, cleanup } from "@testing-library/react";
import { onlineManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { vi } from "vitest";
import { installQueryAutoRetry } from "../lib/queryAutoRetry";
import { queryClient } from "../lib/queryClient";
import { installRefreshOnReturn } from "../lib/refreshOnReturn";
import { resetWorkspaceDeviceCache } from "../shared/hooks/useWorkspaceSetting";
import { OfflineActionError } from "../shared/utils/offlinePolicy";
import { fs, type Data } from "./queuedServer";

// The app's own query settings over the server of `queuedServer.ts`: opened, left to settle, and closed. Each opening gets a client of
// its own, or what a closed app kept in memory (`onServerOf` in `useDebts.ts`) would still be known to the next one.

const freshClient = () => {
  const client = new QueryClient({ defaultOptions: queryClient.getDefaultOptions() });
  installQueryAutoRetry(client);
  installRefreshOnReturn(client);
  return client;
};
export const memory = { client: freshClient() };

export const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={memory.client}>{children}</QueryClientProvider>;

export const settle = (ms = 60) => act(() => new Promise<void>((r) => setTimeout(r, ms)));

/** Until the server has answered everything and the app has done what comes after it. */
export const allLanded = async () => {
  const { client } = memory;
  await act(() => vi.waitUntil(() => fs.state.queue.length === 0 && client.isMutating() === 0 && client.isFetching() === 0, { timeout: 10_000, interval: 5 }));
  await settle();
};

/** Nothing in memory: the app as it starts now, by the clock its returns are counted from (`refreshOnReturn`). */
const forget = () => {
  memory.client.clear();
  memory.client = freshClient();
  resetWorkspaceDeviceCache();
  // A fresh start of the library: it takes the device for online until an event says otherwise.
  onlineManager.setOnline(true);
};

/** The process is gone: what waited in memory is lost, what Firestore queued is on the disk. An hour passes. */
export async function closeApp(app: { unmount: () => void }) {
  app.unmount();
  for (const write of fs.state.queue) {
    // To the closed app the write is over, or `syncList` would count its delete as on its way for ever: an error nothing tries again.
    write.answer(new OfflineActionError("bulk"));
    write.answer = () => {};
  }
  await settle(5);
  vi.setSystemTime(new Date(Date.now() + 60 * 60 * 1000));
  forget();
}

let tests = 0;
/** 15 January 2027, noon, and later at every test: `syncList` keeps the last read of the user's document by the clock. */
export function startOfTest(seed: Record<string, Data>) {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2027, 0, 15, 12 + 5 * tests++));
  vi.spyOn(navigator, "onLine", "get").mockImplementation(() => fs.state.online);
  fs.reset(seed);
  forget();
}

/** After a test: nothing of it is left for the next. */
export function endOfTest() {
  fs.signal(true);
  cleanup();
  forget();
  vi.useRealTimers();
  vi.restoreAllMocks();
}
