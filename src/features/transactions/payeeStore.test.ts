import { describe, it, expect } from "vitest";
import { addPayee, filterPayees, isUnsavedPayee, payeeMatch, removePayee, renamePayee, sortPayees, validatePayee, MAX_PAYEE_LENGTH } from "./payeeStore";

describe("payeeKey", () => {
  it("ignores case and surrounding whitespace", () => {
    expect(nameKey("  Shell ")).toBe(nameKey("shell"));
  });
});

describe("validatePayee", () => {
  it("rejects an empty or whitespace-only name", () => {
    expect(validatePayee([], "")).toBe("empty");
    expect(validatePayee([], "   ")).toBe("empty");
  });

  it("rejects a name that is already saved, whatever the casing", () => {
    expect(validatePayee(["Shell"], " shell ")).toBe("duplicate");
  });

  it("rejects an over-long name", () => {
    expect(validatePayee([], "x".repeat(MAX_PAYEE_LENGTH + 1))).toBe("tooLong");
    expect(validatePayee([], "x".repeat(MAX_PAYEE_LENGTH))).toBeUndefined();
  });

  it("allows a rename that keeps the same name", () => {
    expect(validatePayee(["Shell"], "Shell", "Shell")).toBeUndefined();
  });

  it("allows a rename that only changes casing", () => {
    expect(validatePayee(["shell"], "Shell", "shell")).toBeUndefined();
  });

  it("still blocks a rename onto a different existing payee", () => {
    expect(validatePayee(["Shell", "BP"], "BP", "Shell")).toBe("duplicate");
  });

  it("accepts a genuinely new name", () => {
    expect(validatePayee(["Shell"], "Aegean")).toBeUndefined();
  });
});

describe("addPayee", () => {
  it("appends a trimmed name", () => {
    expect(addPayee([], "  Shell ")).toEqual(["Shell"]);
  });

  it("refuses a duplicate rather than growing the list", () => {
    expect(addPayee(["Shell"], "shell")).toEqual(["Shell"]);
  });

  it("refuses a blank name", () => {
    expect(addPayee(["Shell"], "  ")).toEqual(["Shell"]);
  });
});

describe("renamePayee", () => {
  it("keeps the entry in its original position", () => {
    expect(renamePayee(["A", "Shell", "B"], "Shell", "Aegean")).toEqual(["A", "Aegean", "B"]);
  });

  it("matches the target case-insensitively", () => {
    expect(renamePayee(["Shell"], "shell", "BP")).toEqual(["BP"]);
  });

  it("can change only the casing of a name", () => {
    expect(renamePayee(["shell"], "shell", "Shell")).toEqual(["Shell"]);
  });

  it("leaves the list alone when the new name clashes", () => {
    expect(renamePayee(["Shell", "BP"], "Shell", "bp")).toEqual(["Shell", "BP"]);
  });

  it("leaves the list alone for a blank new name", () => {
    expect(renamePayee(["Shell"], "Shell", "  ")).toEqual(["Shell"]);
  });
});

describe("removePayee", () => {
  it("removes case-insensitively", () => {
    expect(removePayee(["Shell", "BP"], "shell")).toEqual(["BP"]);
  });

  it("is a no-op for something not in the list", () => {
    expect(removePayee(["Shell"], "Nope")).toEqual(["Shell"]);
  });
});

describe("sortPayees", () => {
  it("sorts alphabetically ignoring case, without mutating the input", () => {
    const input = ["shell", "Aegean", "BP"];
    expect(sortPayees(input)).toEqual(["Aegean", "BP", "shell"]);
    expect(input).toEqual(["shell", "Aegean", "BP"]);
  });
});

describe("filterPayees", () => {
  const payees = ["Fresh Market", "Shell", "Shelter Insurance"];

  it("returns everything for an empty query", () => {
    expect(filterPayees(payees, "  ")).toEqual(payees);
  });

  it("ranks a prefix match above a mid-word match", () => {
    const result = filterPayees(payees, "sh");
    expect(result[result.length - 1]).toBe("Fresh Market");
    expect(result).toContain("Shell");
  });

  it("is case-insensitive", () => {
    expect(filterPayees(payees, "SHELL")).toEqual(["Shell"]);
  });

  it("returns nothing when there is no match", () => {
    expect(filterPayees(payees, "zzz")).toEqual([]);
  });
});

describe("isUnsavedPayee", () => {
  it("is false for a saved payee, whatever the casing", () => {
    expect(isUnsavedPayee(["Shell"], " shell ")).toBe(false);
  });

  it("is true for something not on the list", () => {
    expect(isUnsavedPayee(["Shell"], "Aegean")).toBe(true);
  });

  it("is false for an empty query — there is nothing to use", () => {
    expect(isUnsavedPayee(["Shell"], "   ")).toBe(false);
  });
});

describe("filterPayees — the order the suggestions come in", () => {
  it("offers what starts with what was typed before what merely contains it", () => {
    const payees = ["Michelin Shell", "Shell Rhodes", "Λαϊκή"];

    expect(filterPayees(payees, "shell")).toEqual(["Shell Rhodes", "Michelin Shell"]);
  });

  it("keeps the saved order among equally good matches", () => {
    expect(filterPayees(["Shell B", "Shell A"], "shell")).toEqual(["Shell B", "Shell A"]);
  });

  it("finds a match in the middle of a name", () => {
    expect(filterPayees(["Super Market ΑΒ", "Bakery"], "market")).toEqual(["Super Market ΑΒ"]);
  });
});

describe("filterPayees — two matches that are equally buried", () => {
  it("keeps the saved order when neither starts with what was typed", () => {
    expect(filterPayees(["Super Market", "Mini Market"], "market")).toEqual(["Super Market", "Mini Market"]);
    expect(filterPayees(["Mini Market", "Super Market"], "market")).toEqual(["Mini Market", "Super Market"]);
  });
});

import { frequentPayees, recentPayees, payeesByInitial } from "./payeeStore";
import { nameKey } from "../../shared/utils/nameMatch";

describe("payee suggestions", () => {
  const tx = (description: string, categoryId: string, day: number) => ({ description, categoryId, date: new Date(2026, 8, day) });
  const history = [
    tx("Sklavenitis", "food", 1),
    tx("Lidl", "food", 2),
    tx("sklavenitis", "food", 3),
    tx("Sklavenitis ", "food", 4),
    tx("Lidl", "food", 5),
    tx("AB", "food", 6),
    tx("DEI", "power", 7),
    tx("", "food", 8),
  ];

  it("ranks by use within the category, spelled as last typed", () => {
    expect(frequentPayees(history, "food")).toEqual(["Sklavenitis", "Lidl", "AB"]);
  });

  it("breaks a tie by the most recent", () => {
    expect(frequentPayees([tx("A", "c", 1), tx("B", "c", 2)], "c")).toEqual(["B", "A"]);
  });

  it("looks across everything when no category is chosen, and stops at the limit", () => {
    expect(frequentPayees(history, undefined, 2)).toEqual(["Sklavenitis", "Lidl"]);
  });

  it("lists the last few distinct payees, newest first", () => {
    expect(recentPayees(history, 3)).toEqual(["DEI", "AB", "Lidl"]);
  });

  it("puts Greek letters before Latin ones", () => {
    expect(payeesByInitial(["Aegean", "Άλφα", "Lidl", "Ωμέγα"]).map((g) => g.letter)).toEqual(["Α", "Ω", "A", "L"]);
  });

  it("files names under their first letter, accents dropped, symbols last", () => {
    expect(payeesByInitial(["Ώρα", "Ωκεανός", "Άλφα", "Αβ", "7-Eleven"])).toEqual([
      { letter: "Α", names: ["Αβ", "Άλφα"] },
      { letter: "Ω", names: ["Ωκεανός", "Ώρα"] },
      { letter: "#", names: ["7-Eleven"] },
    ]);
  });
});

describe("payeeMatch — which letters of a suggestion were typed", () => {
  it("finds them ignoring case, and gives offsets into the name as shown", () => {
    expect(payeeMatch("Shell Rhodes", "rho")).toEqual([6, 9]);
    expect("Shell Rhodes".slice(6, 9)).toBe("Rho");
  });

  it("ignores accents and the final sigma, both ways", () => {
    const name = "Καφές Λόφος";
    const hit = payeeMatch(name, "καφεσ");
    expect(hit).toEqual([0, 5]);
    expect(name.slice(...hit!)).toBe("Καφές");
    expect(name.slice(...payeeMatch(name, "ΛΟΦ")!)).toBe("Λόφ");
  });

  it("keeps a decomposed accent with its letter", () => {
    // «έ» typed as ε + combining acute: two code units, one letter on screen.
    const name = "Cafe\u0301 Nero";
    const [start, end] = payeeMatch(name, "cafe")!;
    expect(name.slice(start, end)).toBe("Cafe");
    expect(payeeMatch(name, "ne")).toEqual([6, 8]);
  });

  it("collapses extra spaces in what is typed", () => {
    expect(payeeMatch("Super Market", "super   mar")).toEqual([0, 9]);
  });

  it("is null when nothing is typed or nothing matches", () => {
    expect(payeeMatch("Lidl", "  ")).toBeNull();
    expect(payeeMatch("Lidl", "zz")).toBeNull();
  });

  it("lists a name typed in the other alphabet too, after the letter-for-letter hits", () => {
    expect(filterPayees(["Σκλαβενίτης", "Skroutz", "Lidl"], "sk")).toEqual(["Skroutz", "Σκλαβενίτης"]);
    expect(filterPayees(["Shell", "Καφές"], "σελ")).toEqual(["Shell"]);
  });

  it("agrees with the filter: a name is listed exactly when it has a match", () => {
    const payees = ["Καφές Λόφος", "Shell", "Fresh Market", "Lidl"];
    for (const q of ["καφε", "sh", "ΛΟΦΟΣ", "x", "e"]) {
      expect(filterPayees(payees, q)).toEqual(
        payees.filter((p) => payeeMatch(p, q)).sort((a, b) => (payeeMatch(a, q)![0] === 0 ? 0 : 1) - (payeeMatch(b, q)![0] === 0 ? 0 : 1)),
      );
    }
  });
});
