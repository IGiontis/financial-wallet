import type { ReactNode } from "react";
import { useGrow } from "../../../shared/motion/onArrival";
import styles from "./css/ProgressRing.module.css";

/** How far a goal or an investment is, as a ring with its words in the middle: drawn from twelve o'clock when first seen. */
export function ProgressRing({ pct, accent, size, stroke, children }: { /** 0–100. */ pct: number; /** The name of a colour token. */ accent: string; size: number; stroke: number; children: ReactNode }) {
  const arc = useGrow("arc");
  const at = { cx: size / 2, cy: size / 2, r: (size - stroke) / 2, fill: "none", strokeWidth: stroke };
  const filled = Math.max(0, Math.min(pct, 100));
  return (
    <div className={styles.ring} style={{ width: size, height: size }}>
      <svg width={size} height={size} aria-hidden>
        <circle {...at} stroke={`color-mix(in srgb, var(${accent}) var(--tone-track), transparent)`} />
        {filled > 0 && <circle ref={arc} {...at} stroke={`var(${accent})`} strokeLinecap="round" pathLength={100} strokeDasharray="100 100" strokeDashoffset={100 - filled} />}
      </svg>
      <span className={styles.centre} style={{ fontSize: size > 80 ? "var(--fs-body)" : "var(--fs-lead)" }}>{children}</span>
    </div>
  );
}

export default ProgressRing;
