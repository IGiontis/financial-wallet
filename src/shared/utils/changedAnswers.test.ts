import { describe, expect, it } from "vitest";
import { asNumber } from "./sameValues";
import { changedAnswers, type Answer } from "./changedAnswers";

interface Form {
  name: string;
  amount: string;
  note?: string;
}
const answers: Answer<Form>[] = [
  { label: "Name", of: (v) => v.name, say: (v) => v.name.trim() },
  { label: "Amount", of: (v) => asNumber(v.amount), say: (v) => `€${v.amount}` },
  { label: "Note", of: (v) => v.note, say: (v) => v.note ?? "" },
];
const stored: Form = { name: "Rent", amount: "100" };

describe("changedAnswers", () => {
  it("is the answers that differ, in the form's order, before and after", () => {
    expect(changedAnswers(stored, { name: "Home", amount: "120", note: "" }, answers)).toEqual([
      { label: "Name", from: "Rent", to: "Home" },
      { label: "Amount", from: "€100", to: "€120" },
    ]);
  });

  it("compares by meaning, as «No change, no Save» does: a space, a decimal or an empty note is no change", () => {
    expect(changedAnswers(stored, { name: " Rent ", amount: "100.00", note: " " }, answers)).toEqual([]);
  });

  it("says what was given for the first time and what was taken away", () => {
    expect(changedAnswers(stored, { ...stored, note: "cash" }, answers)).toEqual([{ label: "Note", from: "", to: "cash" }]);
    expect(changedAnswers({ ...stored, note: "cash" }, stored, answers)).toEqual([{ label: "Note", from: "cash", to: "" }]);
  });

  it("a new record has nothing to compare", () => {
    expect(changedAnswers(undefined, stored, answers)).toEqual([]);
    expect(changedAnswers(null, stored, answers)).toEqual([]);
  });
});
