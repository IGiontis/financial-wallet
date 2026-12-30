import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

// The rule is `offlinePolicy`: a deletion waits for a connection, refused in the data layer whatever the screen did. A new
// delete without `requireConnection` would be queued offline, decided against a copy that may be hours old.

const FOLDER = join(process.cwd(), "src/firebase");

/** Each top-level function of the data layer: its name and its text up to the next one. */
const functions = readdirSync(FOLDER, { recursive: true, encoding: "utf8" })
  .filter((file) => file.endsWith(".ts") && !file.includes(".test."))
  .flatMap((file) =>
    readFileSync(join(FOLDER, file), "utf8")
      .split(/^(?=(?:export )?(?:const|(?:async )?function) \w+)/m)
      .map((text) => ({ name: /^(?:export )?(?:const|(?:async )?function) (\w+)/.exec(text)?.[1] ?? "", text })),
  );

/** They delete what they are handed: whoever calls one counts as deleting. */
const HELPERS = ["putOps", "commitUnlogged", "commitDeleteGroups", "commitOps"];
const deletes = functions.filter(({ name, text }) => !HELPERS.includes(name) && new RegExp(`\\b(batch\\.delete|deleteDoc|${HELPERS.join("|")})\\(`).test(text));

/** The ones that delete without asking for a connection themselves, and why that is right. */
const WITHOUT: Record<string, string> = {
  saveClosing: "an edit: the personal record goes only when the day comes to 0",
  commitDebtCash: "a debt's own money records, gone with the save that takes them away",
  changeSavedPayees: "a name in a list of the user's document: no record goes",
};

describe("a deletion waits for a connection", () => {
  it("finds the functions that delete", () => {
    expect(deletes.map((f) => f.name)).toEqual(expect.arrayContaining(["deleteTransaction", "deleteBill", "deleteInvestmentGoal", "deleteClosing", "mergeCategoriesEverywhere", "deleteAllUserData"]));
  });

  it("every one of them asks for it, or is named here with the reason", () => {
    const unguarded = deletes.filter(({ text }) => !/\brequireConnection\(/.test(text)).map((f) => f.name);
    expect(unguarded.sort()).toEqual(Object.keys(WITHOUT).sort());
  });
});
