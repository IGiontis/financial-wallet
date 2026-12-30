import type { QueryClient } from "@tanstack/react-query";

/** Resolves once no save of this app is on its way. */
export const savesAnswered = (client: QueryClient) =>
  new Promise<void>((answered) => {
    const check = () => client.isMutating() === 0 && (stop(), answered());
    const stop = client.getMutationCache().subscribe(check);
    check();
  });
