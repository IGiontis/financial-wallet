import { use, useEffect, useRef, useState } from "react";
import { ARRIVE_MS, ArrivalContext, whenSeen } from "../../../shared/motion/onArrival";
import echarts from "./echartsSetup";

type EChartsInstance = ReturnType<typeof echarts.init>;

/**
 * Thin binding between React and one ECharts instance. Not `echarts-for-react`: it defers its first `setOption` until
 * the instance emits `finished`, which one with no option never does, so the chart stays blank.
 */
export function EChart({ option, ariaLabel }: { option: unknown; ariaLabel?: string }) {
  const holder = useRef<HTMLDivElement>(null);
  const chart = useRef<EChartsInstance | null>(null);
  const arrives = use(ArrivalContext);
  // Drawn when it is seen, so its drawing is seen too.
  const [seen, setSeen] = useState(!arrives);

  useEffect(() => {
    if (!seen && holder.current) return whenSeen(holder.current, () => setSeen(true));
  }, [seen]);

  useEffect(() => {
    const element = holder.current;
    if (!element) return;

    const instance = echarts.init(element, undefined, { renderer: "svg" });
    chart.current = instance;

    // The card fixes its height in CSS but the width follows the grid, so the
    // instance has to be told whenever its box changes.
    const observer = new ResizeObserver(() => instance.resize());
    observer.observe(element);

    return () => {
      observer.disconnect();
      instance.dispose();
      chart.current = null;
    };
  }, []);

  useEffect(() => {
    // notMerge: a theme change swaps every colour at once, and a merge would
    // leave the previous palette sitting underneath.
    if (!seen) return;
    chart.current?.setOption({ ...(option as object), animation: arrives, animationDuration: ARRIVE_MS } as Parameters<EChartsInstance["setOption"]>[0], { notMerge: true });
  }, [option, seen, arrives]);

  return <div ref={holder} style={{ width: "100%", height: "100%" }} role="img" aria-label={ariaLabel} />;
}
