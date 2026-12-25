import { sameValues } from "./sameValues";

/** One line of «Τι αλλάζει» on a form's check (`FormCheck`). */
export interface CheckChange {
  label: string;
  /** What is stored; "" = nothing was given. Absent: something added, that had no before. */
  from?: string;
  /** "" = nothing given any more. */
  to: string;
}

/** One answer of a form: what counts as a change of it, and how it is said. */
export interface Answer<V> {
  label: string;
  /** What `useFormChanged` compares of it, so the list and the Save button always agree. */
  of: (values: V) => unknown;
  /** In words; "" when nothing is given. */
  say: (values: V) => string;
}

/** The answers that differ from what is stored — by the comparison of «No change, no Save» (`sameValues`). A new record has none. */
export const changedAnswers = <V>(stored: V | null | undefined, current: V, answers: readonly Answer<V>[]): CheckChange[] =>
  stored === null || stored === undefined ? [] : answers.filter((a) => !sameValues(a.of(stored), a.of(current))).map((a) => ({ label: a.label, from: a.say(stored), to: a.say(current) }));
