import { use, type ReactNode } from "react";
import { ArrivalContext } from "./onArrival";

/** Round what lies under a veil: nothing in it counts up or is drawn while `when`. */
export function StandStill({ when, children }: { when: boolean; children: ReactNode }) {
  const arrives = use(ArrivalContext);
  return <ArrivalContext value={arrives && !when}>{children}</ArrivalContext>;
}
