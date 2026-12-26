import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const success = vi.hoisted(() => vi.fn());
vi.mock("react-toastify", () => ({ toast: { success } }));

import { toastDeleted } from "./toastDeleted";

const screen = (phone: boolean) => {
  window.matchMedia = (() => ({ matches: phone })) as unknown as typeof window.matchMedia;
};

describe("«it was deleted»", () => {
  const before = window.matchMedia;
  beforeEach(() => success.mockClear());
  afterEach(() => {
    window.matchMedia = before;
  });

  it("on a phone is marked as a delete, with a bin", () => {
    screen(true);
    toastDeleted("Το έσοδο διαγράφηκε");
    expect(success).toHaveBeenCalledWith("Το έσοδο διαγράφηκε", expect.objectContaining({ className: "toast-deleted", icon: expect.anything() }));
  });

  it("on a wider screen looks like every other", () => {
    screen(false);
    toastDeleted("Το έσοδο διαγράφηκε");
    expect(success).toHaveBeenCalledWith("Το έσοδο διαγράφηκε");
  });

  it("is what every delete says: no delete is told as a save", () => {
    const files = (dir: string): string[] => readdirSync(dir).flatMap((name) => (statSync(join(dir, name)).isDirectory() ? files(join(dir, name)) : [join(dir, name)]));
    const wrong = files(join(__dirname, "..", ".."))
      .filter((file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$|toastDeleted\.tsx$/.test(file))
      .flatMap((file) =>
        readFileSync(file, "utf8")
          .split("\n")
          .filter((line) => /toast\.success\(/.test(line) && /[a-z]Deleted"|\bdeleted"|deleteSuccess"|resetDone"/.test(line))
          .map((line) => `${file}: ${line.trim()}`),
      );
    expect(wrong).toEqual([]);
  });
});
