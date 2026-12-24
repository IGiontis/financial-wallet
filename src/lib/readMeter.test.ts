import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const demo = vi.hoisted(() => ({ on: false }));
vi.mock("../demo/demoMode", () => ({ isDemo: () => demo.on }));

// A new page load each time: the totals live as long as the page.
let meter: typeof import("./readMeter");
beforeEach(async () => {
  vi.resetModules();
  demo.on = false;
  delete (window as unknown as { __reads?: unknown }).__reads;
  meter = await import("./readMeter");
});
afterEach(() => vi.unstubAllEnvs());

describe("readMeter", () => {
  it("adds up what each list cost, by name", () => {
    meter.meterRead("bills", 12, false);
    meter.meterRead("bills", 3, false);
    meter.meterRead("goals", 5, false);
    expect(meter.totalReads()).toBe(20);
    expect((window as unknown as { __reads: unknown }).__reads).toEqual({ bills: { queries: 2, docs: 15 }, goals: { queries: 1, docs: 5 } });
  });

  it("an empty answer is billed as one read", () => {
    meter.meterRead("bills", 0, false);
    expect(meter.totalReads()).toBe(1);
  });

  it("an answer from the device's cache is free", () => {
    meter.meterRead("bills", 40, true);
    expect(meter.totalReads()).toBe(0);
  });

  it("counts nothing in the demo, nor in the real app", () => {
    demo.on = true;
    meter.meterRead("bills", 40, false);
    demo.on = false;
    vi.stubEnv("DEV", false);
    meter.meterRead("bills", 40, false);
    expect(meter.totalReads()).toBe(0);
  });
});
