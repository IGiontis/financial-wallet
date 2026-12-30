// Tries the security rules on the local Firestore emulator: `npm run rules:test`. The live rules are in the Firebase console;
// `console-copy.rules` is a copy, for this alone (`compare.mjs` tells whether it still is one). Needs Java and the emulator,
// which `npm run emulators` has downloaded.
import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { createServer } from "node:net";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/** A port nobody has, so it never meets another emulator. */
const PORT = await new Promise((resolve, reject) => {
  const probe = createServer().once("error", reject);
  probe.listen(0, "127.0.0.1", () => {
    const { port } = probe.address();
    probe.close(() => resolve(port));
  });
});
const PROJECT = "demo-rules";
const HOST = `http://127.0.0.1:${PORT}`;
const DOCS = `${HOST}/v1/projects/${PROJECT}/databases/(default)/documents`;

const LISTS = ["transactions", "investmentGoals", "investmentContributions", "bills", "billPayments", "debts", "debtPayments", "budgets", "businessEntries"];

/** The least each list accepts, of this user. */
const record = (list, userId, more = {}) => ({
  userId,
  amount: 12.5,
  ...(list === "transactions" ? { type: "expense" } : {}),
  ...(list === "businessEntries" ? { businessId: "shop", incomes: [], expenses: [] } : {}),
  ...(list === "categories" ? { isDefault: false, name: "Μουσική" } : {}),
  ...more,
});

const field = (value) => {
  if (value === null) return { nullValue: null };
  if (typeof value === "string") return { stringValue: value };
  if (typeof value === "boolean") return { booleanValue: value };
  if (typeof value === "number") return { doubleValue: value };
  if (Array.isArray(value)) return { arrayValue: { values: value.map(field) } };
  return { mapValue: { fields: fields(value) } };
};
const fields = (data) => Object.fromEntries(Object.entries(data).map(([key, value]) => [key, field(value)]));

/** An unsigned sign-in, which only the emulator takes. */
const token = (uid) => {
  const part = (data) => Buffer.from(JSON.stringify(data)).toString("base64url");
  const now = Math.floor(Date.now() / 1000);
  return `${part({ alg: "none", typ: "JWT" })}.${part({ iss: `https://securetoken.google.com/${PROJECT}`, aud: PROJECT, sub: uid, user_id: uid, iat: now, exp: now + 3600 })}.`;
};

/** "ok", or "refused" for the rules' own no; anything else is a fault of the check. */
async function ask(method, path, as, data) {
  const res = await fetch(`${DOCS}${path}`, {
    method,
    headers: { "Content-Type": "application/json", ...(as ? { Authorization: `Bearer ${as === OWNER ? "owner" : token(as)}` } : {}) },
    body: data && JSON.stringify(data),
  });
  if (res.ok) return "ok";
  const text = await res.text();
  if (res.status === 403) return "refused";
  throw new Error(`${method} ${path}: ${res.status} ${text}`);
}
/** Past the rules, to put in place what a test starts from. */
const OWNER = Symbol("owner");
const ME = "me";
const OTHER = "other";
let count = 0;

const create = (as, list, data, id = `d${++count}`) => ask("POST", `/${list}?documentId=${id}`, as, { fields: fields(data) });
const read = (as, list, id) => ask("GET", `/${list}/${id}`, as);
const write = (as, list, id, data) => ask("PATCH", `/${list}/${id}`, as, { fields: fields(data) });
const remove = (as, list, id) => ask("DELETE", `/${list}/${id}`, as);
/** The list a screen asks for: everything whose `where` field holds this. */
const query = (as, list, where, value) =>
  ask("POST", ":runQuery", as, { structuredQuery: { from: [{ collectionId: list }], ...(where ? { where: { fieldFilter: { field: { fieldPath: where }, op: "EQUAL", value: field(value) } } } : {}) } });
const stored = async (list, data) => {
  const id = `d${++count}`;
  assert.equal(await create(OWNER, list, data, id), "ok");
  return id;
};

let emulator;
before(async () => {
  const folder = join(homedir(), ".cache", "firebase", "emulators");
  const jar = readdirSync(folder).filter((name) => /^cloud-firestore-emulator.*\.jar$/.test(name)).sort().at(-1);
  assert.ok(jar, "No Firestore emulator here yet: run `npm run emulators` once.");
  emulator = spawn("java", ["-jar", join(folder, jar), "--host", "127.0.0.1", "--port", String(PORT)], { stdio: "ignore" });
  const failed = new Promise((_, reject) => {
    emulator.once("error", reject);
    emulator.once("exit", () => reject(new Error(`The emulator stopped before it was up: is Java installed?`)));
  });
  // Of use only until it is up.
  failed.catch(() => {});
  const up = async () => {
    for (let tries = 0; tries < 120; tries++) {
      if (await fetch(HOST).then((res) => res.ok, () => false)) return;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    throw new Error("The emulator did not start.");
  };
  await Promise.race([up(), failed]);
  const content = readFileSync(fileURLToPath(new URL("./console-copy.rules", import.meta.url)), "utf8");
  const res = await fetch(`${HOST}/emulator/v1/projects/${PROJECT}:securityRules`, { method: "PUT", body: JSON.stringify({ rules: { files: [{ name: "console-copy.rules", content }] } }) });
  assert.ok(res.ok, await res.text());
});
after(() => {
  if (!emulator?.pid || emulator.exitCode !== null) return;
  // On Windows `java` may be a launcher with the real one under it: the two go together.
  if (process.platform === "win32") execFileSync("taskkill", ["/pid", String(emulator.pid), "/T", "/F"], { stdio: "ignore" });
  else emulator.kill();
});

for (const list of [...LISTS, "categories"]) {
  describe(list, () => {
    it("is the user's own: they add, read, list, change and delete", async () => {
      assert.equal(await create(ME, list, record(list, ME), `${list}-mine`), "ok");
      assert.equal(await read(ME, list, `${list}-mine`), "ok");
      assert.equal(await query(ME, list, "userId", ME), "ok");
      assert.equal(await write(ME, list, `${list}-mine`, record(list, ME, { amount: 20 })), "ok");
      assert.equal(await remove(ME, list, `${list}-mine`), "ok");
    });

    it("is closed to anyone else, signed in or not", async () => {
      const id = await stored(list, record(list, ME));
      for (const who of [OTHER, undefined]) {
        assert.equal(await read(who, list, id), "refused");
        assert.equal(await query(who, list, "userId", ME), "refused");
        assert.equal(await query(who, list), "refused");
        assert.equal(await write(who, list, id, record(list, ME, { amount: 1 })), "refused");
        assert.equal(await write(who, list, id, record(list, OTHER)), "refused");
        assert.equal(await remove(who, list, id), "refused");
        assert.equal(await create(who, list, record(list, ME)), "refused");
      }
    });

    it("does not change hands", async () => {
      const id = await stored(list, record(list, ME));
      assert.equal(await write(ME, list, id, record(list, OTHER)), "refused");
      const { userId: _, ...nobodys } = record(list, ME);
      assert.equal(await create(ME, list, nobodys), "refused");
    });

    it("refuses a figure, a text or a size no form writes", async () => {
      const wrong = { "an amount that is text": { amount: "12" }, "an amount past a billion": { amount: 1_000_000_001 }, "a long note": { notes: "α".repeat(1001) }, "a name that is a number": { name: 5 }, "81 fields": Object.fromEntries(Array.from({ length: 81 }, (_, i) => [`f${i}`, 1])), "51 parts": { parts: Array(51).fill("a") } };
      const id = await stored(list, record(list, ME));
      for (const [what, more] of Object.entries(wrong)) {
        assert.equal(await create(ME, list, record(list, ME, more)), "refused", what);
        assert.equal(await write(ME, list, id, record(list, ME, more)), "refused", what);
      }
      assert.equal(await create(ME, list, record(list, ME, { amount: -1_000_000_000, notes: "α".repeat(1000), parts: Array(50).fill("a") })), "ok");
      assert.equal(await create(ME, list, record(list, ME, { notes: null, parts: null })), "ok");
    });

    // The trap of DATABASE.md, «Traps»: why the app never names a document it is not sure of.
    it("refuses a document that is not there, to read, change or delete", async () => {
      assert.equal(await read(ME, list, "missing"), "refused");
      assert.equal(await remove(ME, list, "missing"), "refused");
    });
  });
}

describe("a transaction", () => {
  it("is income, spending or an investment, nothing else", async () => {
    for (const type of ["income", "expense", "investment"]) assert.equal(await create(ME, "transactions", record("transactions", ME, { type })), "ok");
    assert.equal(await create(ME, "transactions", record("transactions", ME, { type: "transfer" })), "refused");
  });
});

describe("a day's closing", () => {
  it("names its business, with 30 incomes and 30 expenses at most", async () => {
    const closing = (more) => create(ME, "businessEntries", record("businessEntries", ME, more));
    assert.equal(await closing({ incomes: Array(30).fill("a"), expenses: Array(30).fill("a"), lineIds: Array(60).fill("a") }), "ok");
    for (const more of [{ businessId: 5 }, { incomes: Array(31).fill("a") }, { expenses: Array(31).fill("a") }, { expenses: "none" }, { lineIds: Array(61).fill("a") }]) assert.equal(await closing(more), "refused", JSON.stringify(more).slice(0, 40));
  });
});

describe("the ready categories", () => {
  it("anyone signed in reads them; nobody makes or touches one", async () => {
    const id = await stored("categories", { name: "Rent", isDefault: true, userId: null });
    assert.equal(await read(ME, "categories", id), "ok");
    assert.equal(await query(ME, "categories", "isDefault", true), "ok");
    assert.equal(await read(undefined, "categories", id), "refused");
    assert.equal(await write(ME, "categories", id, record("categories", ME)), "refused");
    assert.equal(await remove(ME, "categories", id), "refused");
    assert.equal(await create(ME, "categories", record("categories", ME, { isDefault: true })), "refused");
    const mine = await stored("categories", record("categories", ME));
    assert.equal(await write(ME, "categories", mine, record("categories", ME, { isDefault: true })), "refused");
  });
});

describe("the user's document", () => {
  it("is read and written by that user alone", async () => {
    assert.equal(await create(ME, "users", { email: "a@example.com" }, ME), "ok");
    assert.equal(await read(ME, "users", ME), "ok");
    assert.equal(await write(ME, "users", ME, { city: "Athens" }), "ok");
    for (const who of [OTHER, undefined]) {
      assert.equal(await read(who, "users", ME), "refused");
      assert.equal(await write(who, "users", ME, { city: "x" }), "refused");
      assert.equal(await remove(who, "users", ME), "refused");
      assert.equal(await query(who, "users"), "refused");
    }
    assert.equal(await create(ME, "users", {}, OTHER), "refused");
    assert.equal(await remove(ME, "users", ME), "ok");
  });
});

it("anything the rules do not name is shut", async () => {
  assert.equal(await create(ME, "somethingNew", { userId: ME }), "refused");
  assert.equal(await query(ME, "somethingNew", "userId", ME), "refused");
});
