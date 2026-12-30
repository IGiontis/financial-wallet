import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// The library's two calls, replaced by spies before the wrapper is installed,
// so what reaches them is what the wrapper passed on.
const calls: { type: string; options: unknown }[] = [];
vi.mock("react-toastify", () => ({
  cssTransition: () => () => null,
  toast: {
    error: (_: unknown, options: unknown) => calls.push({ type: "error", options }),
    warning: (_: unknown, options: unknown) => calls.push({ type: "warning", options }),
    success: (_: unknown, options: unknown) => calls.push({ type: "success", options }),
  },
}));

const { installToastDefaults, TOAST_CONTAINER, TOAST_MS, TOAST_MS_BY_TYPE } = await import("./toastDefaults");
const { toast } = await import("react-toastify");

describe("toast timings", () => {
  it("keeps a «saved» short, gives the rest time to be read, and pauses while touched", () => {
    expect(TOAST_CONTAINER.autoClose).toBe(TOAST_MS);
    expect(TOAST_MS_BY_TYPE.success).toBeGreaterThanOrEqual(2500);
    expect(TOAST_MS_BY_TYPE.success).toBeLessThanOrEqual(3000);
    expect(TOAST_MS).toBeGreaterThan(TOAST_MS_BY_TYPE.success);
    expect(TOAST_CONTAINER).toMatchObject({ pauseOnHover: true, pauseOnFocusLoss: true, draggable: true, closeOnClick: true });
  });

  it("keeps errors and warnings longer, unless a call says otherwise", () => {
    installToastDefaults();
    installToastDefaults(); // twice is once
    toast.error("x");
    toast.warning("y");
    toast.error("z", { autoClose: 2000 });
    toast.success("w");
    expect(calls).toEqual([
      { type: "error", options: { autoClose: TOAST_MS_BY_TYPE.error } },
      { type: "warning", options: { autoClose: TOAST_MS_BY_TYPE.warning } },
      { type: "error", options: { autoClose: 2000 } },
      { type: "success", options: { autoClose: TOAST_MS_BY_TYPE.success } },
    ]);
    expect(TOAST_MS_BY_TYPE.error).toBeGreaterThan(TOAST_MS);
  });
});

const read = (...at: string[]) => readFileSync(join(__dirname, "..", ...at), "utf8").replace(/\r\n/g, "\n").replace(/\/\*[\s\S]*?\*\//g, "");
const theme = read("styles", "theme.css");
const motion = read("shared", "motion", "motion.css");
const rule = (css: string, selector: string) => {
  const at = css.indexOf(`\n${selector} {`);
  return at < 0 ? "" : css.slice(at, css.indexOf("\n}", at));
};

describe("toast place", () => {
  it("is at the top right on a wider screen, in the middle on a phone, the newest first", async () => {
    // jsdom has no phone-sized screen: this is the laptop's container.
    expect(TOAST_CONTAINER).toMatchObject({ position: "top-right", newestOnTop: true, draggableDirection: "x" });
    vi.resetModules();
    const wide = window.matchMedia;
    window.matchMedia = ((query: string) => ({ matches: query === "(max-width: 575.98px), (max-height: 500px)" })) as typeof window.matchMedia;
    try {
      const phone = await import("./toastDefaults");
      expect(phone.TOAST_CONTAINER).toMatchObject({ position: "top-center", newestOnTop: true, draggableDirection: "y" });
    } finally {
      window.matchMedia = wide;
    }
  });

  it("is under the top bar, and at the very top while a phone's dialog or the «+»'s menu is open", () => {
    expect(theme).toMatch(/--toastify-toast-top:\s*calc\(var\(--topbar-height\)\s*\+\s*var\(--space-\d\)/);
    expect(theme).toMatch(/body:has\(\.modal\.show, \[aria-labelledby="fab-question"\]\) \.Toastify \.Toastify__toast-container\s*\{\s*top:\s*calc\(var\(--space-2\)/);
    expect(read("features", "layout", "AddFab.tsx")).toContain('aria-labelledby="fab-question"');
  });

  it("the page beside a pill stays in reach", () => {
    expect(rule(theme, ".Toastify .Toastify__toast-container")).toContain("pointer-events: none");
    expect(rule(theme, ".Toastify .Toastify__toast")).toContain("pointer-events: auto");
  });
});

describe("toast colour and mark", () => {
  it("green for a save, dark grey for a delete, red only for what went wrong", () => {
    expect(rule(theme, ".Toastify .Toastify__toast--success")).toContain("--toast-fill: var(--toast-good)");
    expect(rule(theme, ".Toastify .Toastify__toast.toast-deleted")).toContain("--toast-fill: var(--text-2)");
    expect(theme.match(/--toast-fill: var\(--toast-bad\)/g)).toHaveLength(1);
    expect(rule(theme, ".Toastify .Toastify__toast--error")).toContain("--toast-fill: var(--toast-bad)");
  });

  it("each kind has a mark of its own shape, not its colour alone", () => {
    const icon = TOAST_CONTAINER.icon as unknown as (props: { type: string }) => { type: unknown };
    const marks = ["success", "error", "info"].map((type) => icon({ type }).type);
    expect(new Set(marks).size).toBe(3);
  });
});

describe("the drop", () => {
  // The library ends a toast at the first `animationend` it hears, a child's too: a shorter one would cut the pill's own.
  it("the pill and its mark take the same time, in and out", () => {
    for (const [way, time] of [["enter", "--motion-toast-in"], ["exit", "--motion-toast-out"]]) {
      const both = rule(theme, `.toast-${way},\n.toast-${way} .Toastify__toast-icon`);
      expect(both.match(/animation: /g)).toHaveLength(1);
      expect(both).toContain(`var(${time})`);
    }
  });

  it("the mark does not move again once the pill is open", () => {
    expect(rule(theme, ".Toastify .Toastify__toast-icon")).toContain("animation: none");
    expect(theme.indexOf("\n.Toastify .Toastify__toast-icon {")).toBeLessThan(theme.indexOf("\n.toast-enter .Toastify__toast-icon {"));
  });

  it("opens and closes in under a second each", () => {
    const ms = (name: string) => Number(new RegExp(`${name}: (\\d+)ms`).exec(read("styles", "shape.css"))![1]);
    expect(ms("--motion-toast-in")).toBeLessThan(1000);
    expect(ms("--motion-toast-out")).toBeLessThan(1000);
  });

  it("the way out starts where the way in ended, and ends where it began", () => {
    const frames = (name: string) => motion.slice(motion.indexOf(`@keyframes ${name} {`)).split("\n}\n")[0];
    const open = "clip-path: inset(0 round var(--radius-pill))";
    expect(frames("toast-drop").trimEnd()).toMatch(/100% \{[^}]*\}$/);
    expect(frames("toast-drop").split("100% {")[1]).toContain(open);
    expect(frames("toast-drop-back").split("0% {")[1]).toContain(open);
    expect(frames("toast-drop").split("0% {")[1]).toContain("scale(0)");
    expect(frames("toast-drop-back").split("100% {")[1]).toContain("scale(0)");
  });

  it("plays where the device asks for less motion too, and only fades with «Κινούμενα εφέ» off", () => {
    const reduced = theme.split("@media (prefers-reduced-motion: reduce) {").slice(1).map((rest) => rest.split("\n}\n")[0]);
    expect(reduced.join("\n")).not.toMatch(/toast-/);
    for (const way of ["enter", "exit"]) expect(rule(theme, `:root[data-motion="off"] .toast-${way}`)).toContain("animation: fade-in ");
  });
});
