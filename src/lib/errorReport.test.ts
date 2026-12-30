import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// What leaves the device when something breaks: the kind and the place, never the message, once each, and only after a yes.

const sent = vi.hoisted(() => [] as { name: string; params: Record<string, string> }[]);
const allowed = vi.hoisted(() => ({ now: true }));
vi.mock("./analytics", () => ({
  analyticsAllowed: () => allowed.now,
  sendEvent: async (name: string, params: Record<string, string>) => void sent.push({ name, params }),
}));

const CHROME = `TypeError: Cannot read properties of undefined (reading 'Ενοίκιο 450 €')
    at total (https://myfiwallet.netlify.app/assets/BillsPage-DWuUkq2S.js:1:20431)
    at row (https://myfiwallet.netlify.app/assets/BillsPage-DWuUkq2S.js:1:18000)
    at Object.react_stack_bottom_frame (https://myfiwallet.netlify.app/assets/react-Cx12ab_-.js:8:120)`;
const SAFARI = `total@https://myfiwallet.netlify.app/assets/BillsPage-DWuUkq2S.js:1:20431
@https://myfiwallet.netlify.app/assets/index-DpTpBJUY.js:2:77`;

const broken = (stack = CHROME, extra: object = {}) => Object.assign(new TypeError("Ενοίκιο 450 €"), { stack }, extra);

let report: typeof import("./errorReport");
beforeEach(async () => {
  vi.resetModules();
  report = await import("./errorReport");
  sent.length = 0;
  allowed.now = true;
});

describe("the place of an error", () => {
  it("is one spot for each built file, in Chrome's words and in Safari's", () => {
    expect(report.errorPlace(CHROME)).toBe("BillsPage-DWuUkq2S.js:1:20431 < react-Cx12ab_-.js:8:120");
    expect(report.errorPlace(SAFARI)).toBe("BillsPage-DWuUkq2S.js:1:20431 < index-DpTpBJUY.js:2:77");
  });

  it("keeps whole spots within what Analytics takes", () => {
    const long = ["a", "b", "c"].map((letter) => `at x (https://x/assets/${letter.repeat(40)}-12345678.js:1:1)`).join("\n");
    const place = report.errorPlace(long);
    expect(place.length).toBeLessThanOrEqual(100);
    expect(place).toBe(`${"a".repeat(40)}-12345678.js:1:1`);
  });

  it("is nothing for code that is not the app's", () => {
    expect(report.errorPlace("at x (chrome-extension://abc/content.js:1:2)")).toBe("");
    expect(report.errorPlace(undefined)).toBe("");
  });
});

describe("telling an error", () => {
  it("says its kind and its place, and nothing of its message", () => {
    report.reportAppError(broken());
    expect(sent).toEqual([{ name: "code_error", params: { error_kind: "TypeError", error_place: "BillsPage-DWuUkq2S.js:1:20431 < react-Cx12ab_-.js:8:120" } }]);
    expect(JSON.stringify(sent)).not.toMatch(/Ενοίκιο|450/);
  });

  it("names a Firebase error by its code", () => {
    report.reportAppError(broken(CHROME, { code: "permission-denied" }));
    expect(sent[0].params.error_kind).toBe("permission-denied");
  });

  it("says the same one once, and ten a visit at most", () => {
    report.reportAppError(broken());
    report.reportAppError(broken());
    expect(sent).toHaveLength(1);
    for (let n = 0; n < 30; n++) report.reportAppError(broken(CHROME.replace("20431", String(n))));
    expect(sent).toHaveLength(10);
  });

  it("is silent without a yes, for an extension's error, for no connection and for what the app refuses itself", () => {
    allowed.now = false;
    report.reportAppError(broken());
    allowed.now = true;
    report.reportAppError(broken("at x (chrome-extension://abc/content.js:1:2)"));
    report.reportAppError(broken(CHROME, { code: "unavailable" }));
    report.reportAppError(broken(CHROME, { name: "OfflineActionError" }));
    report.reportAppError(Object.assign(new TypeError("Failed to fetch dynamically imported module"), { stack: CHROME }));
    report.reportAppError("a word");
    report.reportAppError(undefined);
    expect(sent).toEqual([]);
  });
});

describe("what nothing else catches", () => {
  let stop: () => void;
  beforeEach(() => void (stop = report.installErrorReport()));
  afterEach(() => stop());

  it("is told: an error, and a promise nobody was waiting for", () => {
    window.dispatchEvent(new ErrorEvent("error", { error: broken() }));
    window.dispatchEvent(Object.assign(new Event("unhandledrejection"), { reason: broken(SAFARI) }));
    expect(sent.map((event) => event.params.error_place)).toEqual([report.errorPlace(CHROME), report.errorPlace(SAFARI)]);
  });

  it("is told no more once it is taken off", () => {
    stop();
    // The test runner fails on an error event that nobody listens to.
    const someone = () => undefined;
    window.addEventListener("error", someone);
    window.dispatchEvent(new ErrorEvent("error", { error: broken() }));
    window.removeEventListener("error", someone);
    expect(sent).toEqual([]);
  });
});
