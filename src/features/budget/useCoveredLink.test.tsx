import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { useCoveredLink } from "./useCoveredLink";
import type { Debt } from "../../shared/types/IndexTypes";

// A debt that paid part of a goal waits for its goal and expense before Save
// and Delete — and a read that fails is read again by the app on its own
// (`installQueryAutoRetry`, rule 6), never by a «try again» the user presses.

const reads = vi.hoisted(() => ({ contributions: vi.fn(), goals: vi.fn() }));
vi.mock("../../shared/hooks/useAuth", () => ({ useAuth: () => ({ currentUser: { uid: "u" } }) }));
vi.mock("../../firebase/firestore", () => ({ getAllContributions: reads.contributions, getInvestmentGoals: reads.goals }));
vi.mock("./useInvestments", () => ({ investmentKeys: { contributions: (u: string) => ["investments", u, "contributions"], goals: (u: string) => ["investments", u, "goals"] } }));
vi.mock("../transactions/hooks/useTransactions", () => ({ useTransactions: () => ({ data: [], isError: false, refetch: vi.fn() }) }));
vi.mock("../debts/useDebts", () => ({ useDebts: () => ({ data: [], isError: false, refetch: vi.fn() }) }));

const day = new Date(2026, 9, 20);
const debt = { id: "d1", userId: "u", person: "Nikos", direction: "owed_by_me", amount: 100, date: day, accountId: "", forGoalId: "ski", createdAt: day, updatedAt: day } as Debt;

let client: QueryClient;
const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;

beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  reads.contributions.mockReset();
  reads.goals.mockReset().mockResolvedValue([{ id: "ski", name: "Ski" }]);
});

describe("useCoveredLink", () => {
  it("asks nothing of a debt that paid no goal, and is ready at once", () => {
    const { result } = renderHook(() => useCoveredLink({ ...debt, forGoalId: undefined }), { wrapper });
    expect(result.current).toMatchObject({ ready: true, link: undefined });
    expect(reads.contributions).not.toHaveBeenCalled();
  });

  it("is not ready while a read has failed, and becomes ready once a new read comes in — nothing to press", async () => {
    reads.contributions.mockRejectedValueOnce(new Error("offline")).mockResolvedValue([]);
    const { result } = renderHook(() => useCoveredLink(debt), { wrapper });
    await waitFor(() => expect(client.getQueryState(["investments", "u", "contributions"])?.status).toBe("error"));
    expect(result.current.ready).toBe(false);
    expect(result.current).not.toHaveProperty("retry");
    // What the app's own retry does (installQueryAutoRetry): read it again.
    await client.refetchQueries({ queryKey: ["investments", "u", "contributions"] });
    await waitFor(() => expect(result.current.ready).toBe(true));
    expect(result.current.goalName).toBe("Ski");
  });
});
