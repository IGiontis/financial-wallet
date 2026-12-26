import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook } from "@testing-library/react";
import { useAccessState } from "./useHasAccess";

// A read of the settings that failed is not an answer: counted as "off", the business page would say «δεν βρέθηκε» to
// someone who has it on.

const state = vi.hoisted(() => ({ on: false, missing: true }));

vi.mock("./useWorkspaceSetting", () => ({
  useWorkspaceSetting: () => [state.on, () => {}],
  useWorkspaceMissing: () => state.missing,
}));

beforeEach(() => {
  state.on = false;
  state.missing = true;
});

describe("useAccessState", () => {
  it("no answer yet — the read has not come, or has only failed, and the device holds none: unknown, never off", () => {
    expect(renderHook(() => useAccessState("business")).result.current).toBe("unknown");
  });

  it("the account's answer (or this device's copy of it) says off: off", () => {
    state.missing = false;
    expect(renderHook(() => useAccessState("business")).result.current).toBe("off");
  });

  it("switched on: on, whatever else is known", () => {
    state.on = true;
    expect(renderHook(() => useAccessState("business")).result.current).toBe("on");
    state.missing = false;
    expect(renderHook(() => useAccessState("business")).result.current).toBe("on");
  });
});
