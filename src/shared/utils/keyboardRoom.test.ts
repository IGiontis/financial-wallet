import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { installKeyboardRoom, seenBottom } from "./keyboardRoom";

// An iPhone of 844: the keyboard takes 336 and the page stays 844 tall. What shows is `visualViewport`.

const seen = Object.assign(new EventTarget(), { height: 844, offsetTop: 0, scale: 1 });
const root = document.documentElement;
const vars = () => [root.style.getPropertyValue("--screen-top"), root.style.getPropertyValue("--keyboard"), root.hasAttribute("data-keyboard")];
const shows = (height: number, offsetTop = 0, scale = 1) => {
  Object.assign(seen, { height, offsetTop, scale });
  seen.dispatchEvent(new Event("resize"));
};
const scrolled = vi.fn();

beforeAll(() => {
  Object.defineProperty(window, "innerHeight", { value: 844, configurable: true });
  Object.defineProperty(window, "visualViewport", { value: seen, configurable: true });
  HTMLElement.prototype.scrollIntoView = function (this: HTMLElement, how) {
    scrolled(this.id, (how as ScrollIntoViewOptions).block);
  };
  vi.stubGlobal("requestAnimationFrame", (run: () => void) => (run(), 0));
  document.body.innerHTML = '<input id="find" type="search" /><input id="name" type="text" /><button id="go"></button>';
  installKeyboardRoom();
});
beforeEach(() => {
  shows(844);
  scrolled.mockClear();
});
afterEach(() => (document.activeElement as HTMLElement).blur());

const focus = (id: string) => document.getElementById(id)!.focus();

describe("the room a keyboard leaves", () => {
  it("all of the screen without one, and what is above it with one", () => {
    expect(vars()).toEqual(["0px", "0px", false]);
    expect(seenBottom()).toBe(844);
    shows(508);
    expect(vars()).toEqual(["0px", "336px", true]);
    expect(seenBottom()).toBe(508);
    shows(844);
    expect(vars()).toEqual(["0px", "0px", false]);
  });

  it("follows an iPhone that pushes the page up: the two ends and what shows add up to the screen", () => {
    shows(508, 120);
    expect(vars()).toEqual(["120px", "216px", true]);
    expect(120 + 508 + 216).toBe(844);
  });

  it("a browser's bar, or a page zoomed with two fingers, is no keyboard", () => {
    shows(760);
    expect(vars()).toEqual(["0px", "0px", false]);
    shows(422, 100, 2);
    expect(vars()).toEqual(["0px", "0px", false]);
  });

  it("a box typed into, a search too, only comes into sight: never to the top", () => {
    focus("find");
    expect(scrolled).not.toHaveBeenCalled();
    shows(508);
    expect(scrolled.mock.calls).toEqual([["find", "nearest"]]);
    focus("name");
    expect(scrolled.mock.calls).toEqual([["find", "nearest"], ["name", "nearest"]]);
    focus("go");
    expect(scrolled).toHaveBeenCalledTimes(2);
  });

  describe("in a page that scrolls", () => {
    /** The page shows 0 to `ends`; the search is at `at` with the page where it starts, 300. */
    const page = (at: number, ends = 508) => {
      const main = document.createElement("main");
      main.style.overflowY = "auto";
      main.innerHTML = '<div><input id="in-page" type="search" /></div>';
      document.body.append(main);
      Object.defineProperties(main, { scrollHeight: { value: 3000 }, clientHeight: { value: ends } });
      main.scrollTop = 300;
      const field = main.querySelector("input")!;
      const box = (top: number, bottom: number) => ({ top, bottom }) as DOMRect;
      main.getBoundingClientRect = () => box(0, ends);
      field.getBoundingClientRect = () => box(at - (main.scrollTop - 300), at + 40 - (main.scrollTop - 300));
      return { main, field };
    };
    const type = (field: HTMLInputElement, text: string) => {
      field.value = text;
      field.dispatchEvent(new Event("input", { bubbles: true }));
    };
    const pages: HTMLElement[] = [];
    const open = (at: number) => {
      const made = page(at);
      pages.push(made.main);
      made.field.focus();
      shows(508);
      return made;
    };
    afterEach(() => pages.splice(0).forEach((main) => main.remove()));

    it("typing leaves it where it is while two rows fit under it", () => {
      const { main, field } = open(300);
      type(field, "lidl");
      expect(main.scrollTop).toBe(300);
    });

    it("at the keyboard's edge it moves up by what is missing, once, and not before something is typed", () => {
      const { main, field } = open(460);
      expect(main.scrollTop).toBe(300);
      type(field, "");
      expect(main.scrollTop).toBe(300);
      type(field, "l");
      // 508 − 500 = 8 under it, 160 wanted.
      expect(main.scrollTop).toBe(300 + 152);
      type(field, "li");
      expect(main.scrollTop).toBe(452);
    });

    it("the keyboard gone, the page is back where it was", () => {
      const { main, field } = open(460);
      type(field, "l");
      shows(844);
      expect(main.scrollTop).toBe(300);
    });

    it("put away and brought back on the same box, it goes back again", () => {
      const { main, field } = open(460);
      shows(844);
      shows(508);
      type(field, "l");
      expect(main.scrollTop).toBe(452);
      shows(844);
      expect(main.scrollTop).toBe(300);
    });

    it("scrolled by hand meanwhile, it stays where the reader went", () => {
      const { main, field } = open(460);
      type(field, "l");
      field.dispatchEvent(new Event("touchmove", { bubbles: true }));
      main.scrollTop = 900;
      shows(844);
      expect(main.scrollTop).toBe(900);
    });

    it("another page in its place is left as it is", () => {
      const { main, field } = open(460);
      field.remove();
      main.scrollTop = 0;
      shows(844);
      expect(main.scrollTop).toBe(0);
    });
  });

  it("a list open under its field is told to take its new place, once per change", () => {
    const told = vi.fn();
    window.addEventListener("resize", told);
    shows(508);
    shows(508);
    shows(844);
    window.removeEventListener("resize", told);
    expect(told).toHaveBeenCalledTimes(2);
  });
});
