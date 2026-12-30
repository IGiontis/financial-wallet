import { beforeEach, describe, expect, it, vi } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const success = vi.hoisted(() => vi.fn());
vi.mock("react-toastify", () => ({ toast: { success } }));

import { toastDeleted } from "./toastDeleted";

describe("«it was deleted»", () => {
  beforeEach(() => success.mockClear());

  it("is marked as a delete, with a bin", () => {
    toastDeleted("Το έσοδο διαγράφηκε");
    expect(success).toHaveBeenCalledWith("Το έσοδο διαγράφηκε", expect.objectContaining({ className: "toast-deleted", icon: expect.anything() }));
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
