import { beforeEach, describe, expect, it, vi } from "vitest";

const { error, reportAppError } = vi.hoisted(() => ({ error: vi.fn(), reportAppError: vi.fn() }));
vi.mock("react-toastify", () => ({ toast: { error } }));
vi.mock("../../lib/errorReport", () => ({ reportAppError }));

import { tellFailure } from "./tellFailure";

describe("what did not go through", () => {
  beforeEach(() => vi.clearAllMocks());

  it("tells the reader in their words and us what broke, never one in the other's place", () => {
    const broke = new Error("a detail that is not for the reader");
    tellFailure("Δεν αποθηκεύτηκε", broke);
    expect(error).toHaveBeenCalledExactlyOnceWith("Δεν αποθηκεύτηκε");
    expect(reportAppError).toHaveBeenCalledExactlyOnceWith(broke);
  });
});
