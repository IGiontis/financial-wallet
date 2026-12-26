import type { ReactNode } from "react";
import type { LegendEntry } from "../../../shared/components/InfoLegend";
import { dayTone, type DayToneInput } from "../dayTone";

/**
 * One line of a calendar's key: a miniature square drawn with the classes a day uses (`dayTone`), so the key cannot drift
 * from the squares.
 */
export function dayKey(id: string, look: DayToneInput, text: ReactNode): LegendEntry {
  return { id, swatch: <span className={dayTone({ ...look, swatch: true })} />, text };
}
