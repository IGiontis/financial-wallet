import { describe, expect, it, vi } from "vitest";
import { deliverFile } from "./deliverFile";

describe("deliverFile", () => {
  const blob = new Blob(["%PDF"], { type: "application/pdf" });

  it("uses the share sheet where files can be shared", async () => {
    const share = vi.fn(async () => {});
    Object.assign(navigator, { canShare: () => true, share });
    try {
      expect(await deliverFile(blob, "s.pdf", "Statement")).toBe("shared");
      expect(share).toHaveBeenCalledTimes(1);
    } finally {
      Object.assign(navigator, { canShare: undefined, share: undefined });
    }
  });

  it("asks for a fresh tap when the share sheet refuses one that came too late", async () => {
    Object.assign(navigator, { canShare: () => true, share: vi.fn(async () => Promise.reject(new DOMException("late", "NotAllowedError"))) });
    try {
      await expect(deliverFile(blob, "s.pdf", "Statement")).rejects.toMatchObject({ name: "NotAllowedError" });
    } finally {
      Object.assign(navigator, { canShare: undefined, share: undefined });
    }
  });

  it("downloads where there is no share sheet", async () => {
    const createObjectURL = vi.fn(() => "blob:x");
    Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() });
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    expect(await deliverFile(blob, "s.pdf", "Statement")).toBe("downloaded");
    expect(click).toHaveBeenCalledTimes(1);
    click.mockRestore();
  });

  it("downloads even where files can be shared, when told not to share", async () => {
    const share = vi.fn(async () => {});
    Object.assign(navigator, { canShare: () => true, share });
    Object.assign(URL, { createObjectURL: () => "blob:x", revokeObjectURL: vi.fn() });
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    try {
      expect(await deliverFile(blob, "s.pdf", "Statement", false)).toBe("downloaded");
      expect(share).not.toHaveBeenCalled();
    } finally {
      click.mockRestore();
      Object.assign(navigator, { canShare: undefined, share: undefined });
    }
  });
});
