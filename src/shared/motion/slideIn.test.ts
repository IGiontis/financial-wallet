import { afterEach, describe, expect, it, vi } from "vitest";
import { slideIn, whatFollows } from "./slideIn";

const draw = (html: string) => void (document.body.innerHTML = html);
const texts = (els: Element[]) => els.map((el) => el.textContent);
const get = (id: string) => document.getElementById(id)!;
afterEach(() => {
  draw("");
  Reflect.deleteProperty(HTMLElement.prototype, "animate");
});

describe("what follows an element", () => {
  it("its own next siblings", () => {
    draw("<main><i id='me'></i><p>1</p><p>2</p></main>");
    expect(texts(whatFollows(get("me")))).toEqual(["1", "2"]);
  });

  it("where a box holds only it, those of the box; never past the page or the window's body", () => {
    draw("<main><div><i id='me'></i></div><p>1</p></main><p>outside</p>");
    expect(texts(whatFollows(get("me")))).toEqual(["1"]);
    draw("<form><div class='modal-body'><i id='me'></i></div><footer>buttons</footer></form>");
    expect(texts(whatFollows(get("me")))).toEqual([]);
  });
});

describe("sliding in", () => {
  it("nothing where there is nowhere to come from, or nothing to move", () => {
    const animate = vi.fn();
    HTMLElement.prototype.animate = animate;
    draw("<p id='me'></p>");
    slideIn([get("me")], 0)();
    slideIn([], 1)();
    expect(animate).not.toHaveBeenCalled();
  });

  it("stopped, every box stops and the window scrolls as before", () => {
    const cancel = vi.fn();
    HTMLElement.prototype.animate = (() => ({ cancel })) as unknown as typeof HTMLElement.prototype.animate;
    draw("<div class='modal-body' id='body'><p id='a'></p><p id='b'></p></div>");
    const stop = slideIn([get("a"), get("b")], 1);
    expect(get("body").style.overflowX).toBe("hidden");
    stop();
    expect(cancel).toHaveBeenCalledTimes(2);
    expect(get("body").style.overflowX).toBe("");
  });
});
