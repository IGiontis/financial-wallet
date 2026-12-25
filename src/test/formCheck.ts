// What a form's check says (`FormCheck`), read back as data.

const check = () => {
  const found = document.querySelector("[data-form-check]");
  if (!found) throw new Error("no form check on screen");
  return found;
};
const text = (el: Element | null | undefined) => (el?.textContent ?? "").replace(/\u00a0/g, " ").trim();

/** «Τι αλλάζει», line by line: [what, before, after] — no before for something added. */
export const checkChanges = (): (string | undefined)[][] =>
  [...check().querySelectorAll("li")].map((li) => [text(li.firstElementChild).replace(/:$/, ""), li.querySelector("s") ? text(li.querySelector("s")) : undefined, text(li.querySelector("strong"))]);

/** The rows: [the answer, what goes with it]. */
export const checkRows = (): string[][] => [...check().querySelectorAll("[class*=words]")].map((words) => [text(words.querySelector("strong")), text(words.querySelector("strong + span"))]);

/** The lines of a sum or of «what will happen»: [what, how much]. */
export const checkLines = (group: Element): string[][] => [...group.querySelectorAll("[class*=line]")].map((line) => [text(line.children[0]), text(line.children[1])]);

/** The whole check, as text. */
export const checkText = () => text(check());
