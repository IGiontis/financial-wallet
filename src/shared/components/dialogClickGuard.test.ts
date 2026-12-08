import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { CLICK_GUARD_MS, dropsClick, installDialogClickGuard } from "./dialogClickGuard";

describe("dropsClick — the rule on its own", () => {
  it("drops a click on the page just after a dialog left", () => {
    expect(dropsClick(1000 + CLICK_GUARD_MS - 1, 1000, undefined)).toBe(true);
  });

  it("lets it through once the moment has passed", () => {
    expect(dropsClick(1000 + CLICK_GUARD_MS, 1000, undefined)).toBe(false);
  });

  it("lets a click into a dialog that came after the last one left (view → its delete confirm)", () => {
    expect(dropsClick(1100, 1000, 1000)).toBe(false);
  });

  it("drops a click into a dialog that was already open underneath", () => {
    expect(dropsClick(1100, 1000, 400)).toBe(true);
  });

  it("does nothing before any dialog has closed", () => {
    expect(dropsClick(5, -Infinity, undefined)).toBe(false);
  });
});

describe("installDialogClickGuard — in a page", () => {
  let clock = 0;
  const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
  const openDialog = () => {
    const wrapper = document.createElement("div");
    document.body.appendChild(wrapper);
    // Reactstrap adds the empty <div>, then React fills it.
    wrapper.innerHTML = '<div class="modal"><button type="button">Διαγραφή</button></div>';
    return wrapper;
  };
  // The way it really goes: React empties the <div> first, then Reactstrap takes it away.
  const closeDialog = (wrapper: HTMLElement) => {
    wrapper.innerHTML = "";
    wrapper.remove();
  };

  beforeAll(() => {
    vi.spyOn(performance, "now").mockImplementation(() => clock);
    installDialogClickGuard();
  });
  afterAll(() => vi.restoreAllMocks());

  it("the second click of a double-click on a dialog's button does not open the row under it", async () => {
    const row = document.createElement("button");
    const onRow = vi.fn();
    row.addEventListener("click", onRow);
    document.body.appendChild(row);

    clock = 1000;
    const dialog = openDialog();
    await flush();
    dialog.querySelector("button")!.click(); // the first click of the double-click
    clock = 1200;
    closeDialog(dialog);
    await flush();

    clock = 1350; // the second click, 150ms after the dialog went
    row.click();
    expect(onRow).not.toHaveBeenCalled();

    clock = 1200 + CLICK_GUARD_MS; // a deliberate click afterwards
    row.click();
    expect(onRow).toHaveBeenCalledTimes(1);
    row.remove();
  });

  it("a dialog that opens as the last one closes takes its clicks at once", async () => {
    clock = 5000;
    const view = openDialog();
    await flush();
    view.querySelector("button")!.click();
    clock = 6000;
    closeDialog(view);
    const confirm = openDialog();
    await flush();
    const onConfirm = vi.fn();
    const button = confirm.querySelector("button")!;
    button.addEventListener("click", onConfirm);

    clock = 6100;
    button.click();
    expect(onConfirm).toHaveBeenCalledTimes(1);
    confirm.remove();
  });

  it("the last dialog closing (modal-open off <body>) raises the guard even with no click inside it", async () => {
    document.body.classList.add("modal-open");
    await flush();
    clock = 7000;
    document.body.classList.remove("modal-open");
    await flush();
    const row = document.createElement("button");
    const onRow = vi.fn();
    row.addEventListener("click", onRow);
    document.body.appendChild(row);
    clock = 7100;
    row.click();
    expect(onRow).not.toHaveBeenCalled();
    row.remove();
  });

  it("closing a tooltip or anything else that is not a dialog never holds clicks back", async () => {
    clock = 9000;
    const tip = document.createElement("div");
    tip.className = "tooltip";
    document.body.appendChild(tip);
    await flush();
    tip.remove();
    await flush();
    const row = document.createElement("button");
    const onRow = vi.fn();
    row.addEventListener("click", onRow);
    document.body.appendChild(row);
    clock = 9050;
    row.click();
    expect(onRow).toHaveBeenCalledTimes(1);
    row.remove();
  });
});
