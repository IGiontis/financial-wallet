import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The app's own file does not load: a stored copy mixed from two builds. No code of the app runs then,
// so the way out is the script in index.html — read from there and run as the browser would.

const script = /<script>([\s\S]*?)<\/script>/.exec(readFileSync("index.html", "utf8"))![1];

const run = (over: { onLine?: boolean; now?: number; stored?: string; noStorage?: boolean } = {}) => {
  let listener: (event: unknown) => void = () => {};
  const kept = new Map(over.stored ? [["myfiwallet:dead-start", over.stored]] : []);
  const caches = { keys: async () => ["workbox-precache-v2-https://x/", "firestore-things"], delete: vi.fn(async () => true) };
  const worker = { unregister: vi.fn(async () => true) };
  const reload = vi.fn();
  const storage = {
    getItem: (key: string) => {
      if (over.noStorage) throw new Error("refused");
      return kept.get(key) ?? null;
    },
    setItem: (key: string, value: string) => void kept.set(key, value),
  };
  const setAttribute = vi.fn();
  const page = {
    document: { documentElement: { setAttribute } },
    addEventListener: (_name: string, fn: typeof listener) => void (listener = fn),
    navigator: { onLine: over.onLine ?? true, serviceWorker: { getRegistrations: async () => [worker] } },
    sessionStorage: storage,
    window: { caches },
    caches,
    location: { reload },
    Date: { now: () => over.now ?? 1_000_000 },
  };
  new Function(...Object.keys(page), script)(...Object.values(page));
  const fail = async (target: object = { tagName: "SCRIPT", type: "module" }) => {
    listener({ target });
    await new Promise((done) => setTimeout(done));
  };
  const saysSo = () => setAttribute.mock.calls.some(([name, value]) => name === "data-start" && value === "failed");
  return { fail, caches, worker, reload, saysSo };
};

beforeEach(() => vi.useRealTimers());
afterEach(() => vi.restoreAllMocks());

describe("the app's file does not load", () => {
  it("drops the stored copy — nothing else that is stored — and loads the page again", async () => {
    const page = run();
    await page.fail();
    expect(page.worker.unregister).toHaveBeenCalledOnce();
    expect(page.caches.delete.mock.calls).toEqual([["workbox-precache-v2-https://x/"]]);
    expect(page.reload).toHaveBeenCalledOnce();
    expect(page.saysSo()).toBe(false);
  });

  it("once: failing again within 30 seconds it stops and says so, later it may try again", async () => {
    const page = run();
    await page.fail();
    await page.fail();
    expect(page.reload).toHaveBeenCalledOnce();
    expect(page.saysSo()).toBe(true);
    const later = run({ stored: "1000000", now: 1_030_000 });
    await later.fail();
    expect(later.reload).toHaveBeenCalledOnce();
  });

  it("touches nothing offline, where the stored copy is all there is, nor with no memory of the last try: it only says so", async () => {
    for (const page of [run({ onLine: false }), run({ noStorage: true })]) {
      await page.fail();
      expect(page.caches.delete).not.toHaveBeenCalled();
      expect(page.reload).not.toHaveBeenCalled();
      expect(page.saysSo()).toBe(true);
    }
  });

  it("leaves other errors alone: a picture, a plain script, the app's own code", async () => {
    const page = run();
    for (const target of [{ tagName: "IMG" }, { tagName: "SCRIPT", type: "" }, {}]) await page.fail(target);
    expect(page.reload).not.toHaveBeenCalled();
    expect(page.saysSo()).toBe(false);
  });
});

describe("a file of an older build", () => {
  it("is answered as missing, before the rule that sends every address to the app", () => {
    const rules = readFileSync("public/_redirects", "utf8").split(/\r?\n/).filter((line) => line && !line.startsWith("#")).map((line) => line.split(/\s+/));
    expect(rules).toEqual([["/assets/*", "/index.html", "404"], ["/*", "/index.html", "200"]]);
  });
});
