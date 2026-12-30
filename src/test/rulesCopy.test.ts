import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { OWNED_COLLECTIONS, USERS_COLLECTION } from "../firebase/ownedCollections";

// The rules themselves are tried on the emulator (`npm run rules:test`); here, that none is forgotten when a collection is added.

const read = (name: string) => readFileSync(join(__dirname, "..", "..", "scripts", "rules", name), "utf8");

it("every collection the app writes has its rules, and its place in their tests", () => {
  const ruled = [...read("console-copy.rules").matchAll(/match \/(\w+)\/\{/g)].map((m) => m[1]).filter((name) => name !== "databases");
  expect(ruled.sort()).toEqual([...OWNED_COLLECTIONS, USERS_COLLECTION].sort());
  const tried = /const LISTS = \[(.*?)\]/.exec(read("check.mjs"))![1];
  expect([...tried.matchAll(/"(\w+)"/g)].map((m) => m[1]).sort()).toEqual(OWNED_COLLECTIONS.filter((name) => name !== "categories").sort());
});
