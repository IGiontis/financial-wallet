import { useRef } from "react";
import { useSteadyWindow } from "./steadyWindow";

/** For a window that goes from one screen to another without a step rail: put first inside `<Modal>`, `step` = the screen it is on. */
export function SteadyScreens({ step }: { step: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  useSteadyWindow(ref, step);
  return <span ref={ref} hidden />;
}
