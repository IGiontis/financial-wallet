import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { DialogFooter } from "./DialogFooter";

const foot = () => document.querySelector(".modal-footer") as HTMLElement;

describe("a dialog's footer", () => {
  it.each(["remove", "back"] as const)("puts `%s` on the left and the way forward on the right", (slot) => {
    const left = <button>left</button>;
    render(<DialogFooter {...(slot === "remove" ? { remove: left } : { back: left })}><button>go</button></DialogFooter>);
    expect([...foot().children].map((part) => part.textContent)).toEqual(["left", "go"]);
  });

  it("gives its width to the main buttons alone with `main`", () => {
    render(<DialogFooter main><button>add</button><button>take out</button></DialogFooter>);
    expect(foot().children).toHaveLength(1);
    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual(["add", "take out"]);
  });

  it("is a plain div on a page", () => {
    const { container } = render(<DialogFooter bare back={<button>back</button>}><button>go</button></DialogFooter>);
    expect(foot()).toBeNull();
    expect(container.firstElementChild).toHaveTextContent("backgo");
  });
});
