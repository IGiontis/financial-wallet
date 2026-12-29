import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { useFreshBalances } from "./useFreshBalances";
import { workspaceKeys } from "../../shared/hooks/useWorkspaceSetting";
import { transactionKeys } from "../transactions/hooks/useTransactions";

// What a balance form asks for as it opens: every ask is a read, so once each, and only then.

vi.mock("../../shared/hooks/useAuth", () => ({ useAuth: () => ({ currentUser: { uid: "u1" } }) }));

const asked: string[] = [];
let client: QueryClient;
const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
const online = (value: boolean) => Object.defineProperty(navigator, "onLine", { value, configurable: true });

/** A page showing the account and its records, with a form that opens and shuts. */
const page = () =>
  renderHook(
    ({ open }) => {
      useQuery({ queryKey: workspaceKeys.all("u1"), initialData: 0, queryFn: () => asked.push("account") });
      useQuery({ queryKey: transactionKeys.all("u1"), initialData: 0, queryFn: () => asked.push("records") });
      useQuery({ queryKey: ["bills", "u1"], initialData: 0, queryFn: () => asked.push("bills") });
      useFreshBalances(open);
    },
    { wrapper, initialProps: { open: false } },
  );

beforeEach(() => {
  asked.length = 0;
  client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
});
afterEach(() => {
  online(true);
  client.clear();
});

describe("useFreshBalances", () => {
  it("asks once for the account and once for its records each time the form opens, and for nothing else", async () => {
    const { rerender } = page();
    expect(asked).toEqual([]);
    rerender({ open: true });
    await waitFor(() => expect(asked).toEqual(["account", "records"]));
    rerender({ open: true });
    rerender({ open: false });
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    expect(asked).toHaveLength(2);
    rerender({ open: true });
    await waitFor(() => expect(asked).toHaveLength(4));
  });

  it("asks for nothing with no connection", async () => {
    online(false);
    page().rerender({ open: true });
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    expect(asked).toEqual([]);
  });
});
