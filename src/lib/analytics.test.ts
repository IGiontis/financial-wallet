import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Nothing of Google's is asked for before a yes, and a yes given for less than what is sent today is asked again.

const google = vi.hoisted(() => ({ asked: 0, events: [] as unknown[][], supported: true, collecting: [] as boolean[] }));
vi.mock("../firebase/config", () => ({ firebaseApp: { name: "app" } }));
vi.mock("firebase/analytics", () => ({
  getAnalytics: () => ({}),
  isSupported: async () => (google.asked++, google.supported),
  setAnalyticsCollectionEnabled: (_: unknown, on: boolean) => void google.collecting.push(on),
  logEvent: (_: unknown, ...event: unknown[]) => void google.events.push(event),
}));

const fresh = () => import("./analytics");

beforeEach(() => {
  vi.resetModules();
  localStorage.clear();
  Object.assign(google, { asked: 0, events: [], supported: true, collecting: [] });
  vi.stubEnv("PROD", true);
  vi.stubEnv("VITE_FIREBASE_MEASUREMENT_ID", "G-TEST");
});
afterEach(async () => {
  // A yes starts Google's library without being waited for: left running, it would find the real one once the test is over.
  await vi.dynamicImportSettled();
  vi.unstubAllEnvs();
});

describe("the answer about cookies", () => {
  it("is kept, a yes and a no alike", async () => {
    const { readConsent, setConsent } = await fresh();
    setConsent("granted");
    expect(readConsent()).toBe("granted");
    setConsent("denied");
    expect(readConsent()).toBe("denied");
    await vi.waitFor(() => expect(google.collecting).toHaveLength(2));
  });

  it("is asked again of who had said yes before errors were part of it, never of who had said no", async () => {
    const { readConsent } = await fresh();
    localStorage.setItem("analytics-consent", "granted");
    expect(readConsent()).toBeUndefined();
    localStorage.setItem("analytics-consent", "denied");
    expect(readConsent()).toBe("denied");
  });
});

it("a no right after a yes is the last word", async () => {
  const { setConsent } = await fresh();
  setConsent("granted");
  setConsent("denied");
  await vi.waitFor(() => expect(google.collecting).toHaveLength(2));
  expect(google.collecting).toEqual([true, false]);
});

describe("sending an event", () => {
  it("goes after a yes, with collection on", async () => {
    const { sendEvent, setConsent } = await fresh();
    setConsent("granted");
    await sendEvent("code_error", { error_kind: "TypeError" });
    expect(google.collecting).toEqual([true]);
    expect(google.events).toEqual([["code_error", { error_kind: "TypeError" }]]);
  });

  it("does not touch Google's library after a no, with no answer, or outside the live build", async () => {
    const { sendEvent, setConsent } = await fresh();
    await sendEvent("code_error", {});
    setConsent("denied");
    await sendEvent("code_error", {});
    vi.resetModules();
    vi.stubEnv("PROD", false);
    const dev = await fresh();
    dev.setConsent("granted");
    await dev.sendEvent("code_error", {});
    expect(google).toMatchObject({ asked: 0, events: [] });
  });

  it("says nothing where the browser has no room for analytics", async () => {
    const { sendEvent, setConsent } = await fresh();
    google.supported = false;
    setConsent("granted");
    await expect(sendEvent("code_error", {})).resolves.toBeUndefined();
    expect(google.events).toEqual([]);
  });
});
