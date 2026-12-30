import { afterEach, describe, expect, it } from "vitest";
import { dialogOpen, formInUse, formsClosed } from "./formOpen";

const add = (className: string) => document.body.appendChild(Object.assign(document.createElement("div"), { className }));
afterEach(() => document.body.replaceChildren());

describe("a form on screen", () => {
  it("a dialog is open only while it shows", () => {
    expect(dialogOpen()).toBe(false);
    const dialog = add("modal fade");
    expect(dialogOpen()).toBe(false);
    dialog.classList.add("show");
    expect(dialogOpen()).toBe(true);
  });

  it("a page's form counts once something is typed in it", () => {
    expect(formInUse(false)).toEqual({});
    expect(formInUse(true)).toEqual({ "data-form-in-use": "" });
  });

  it("formsClosed answers at once with none open, else when the last one is gone", async () => {
    await formsClosed();
    const dialog = add("modal");
    let closed = false;
    const waiting = formsClosed().then(() => (closed = true));
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(closed).toBe(false);
    dialog.remove();
    await waiting;
    expect(closed).toBe(true);
  });
});
