import { createContext } from "react";

/** The step (a month, a page of months) of the `StepSlide` around: what changes together with it slides, and does not also roll. */
export const StepContext = createContext<number | undefined>(undefined);
