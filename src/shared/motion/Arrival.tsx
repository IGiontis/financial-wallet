import { useState, type ReactNode } from "react";
import { ArrivalContext, canArrive } from "./onArrival";

/** Around a page whose figures count up and whose charts are drawn as they are first seen (the Overview, Statistics). */
export function Arrival({ children }: { children: ReactNode }) {
  const [arrives] = useState(canArrive);
  return <ArrivalContext value={arrives}>{children}</ArrivalContext>;
}

export default Arrival;
