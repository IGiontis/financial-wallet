import { useMoneyAccounts } from "../../features/accounts/useMoneyAccounts";
import type { OpeningBalance } from "../utils/balance";

/**
 * Where the balance is counted from: the latest reading of the banks, or nothing, and then the balance is the net of every
 * record. `anchors`: every reading, oldest first, for the charts that draw a balance month by month.
 */
export function useOpeningBalance(): {
  opening: OpeningBalance | undefined;
  anchors: OpeningBalance[];
  /** Where `opening` came from. */
  source: "readings" | undefined;
  isLoading: boolean;
  /** Nothing to count from yet — see `useMoneyAccounts`. */
  missing: boolean;
} {
  const { anchors, latest, isLoading, missing } = useMoneyAccounts();
  const opening = anchors.at(-1);
  const source = latest ? "readings" : undefined;
  return { opening, anchors, source, isLoading, missing };
}
