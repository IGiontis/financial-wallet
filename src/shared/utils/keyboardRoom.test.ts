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

  it("a search goes to the top, so its results show under it; another box only comes into sight", () => {
    focus("find");
    expect(scrolled).not.toHaveBeenCalled();
    shows(508);
    expect(scrolled.mock.calls).toEqual([["find", "start"]]);
    focus("name");
    expect(scrolled.mock.calls).toEqual([["find", "start"], ["name", "nearest"]]);
    focus("go");
    expect(scrolled).toHaveBeenCalledTimes(2);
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
