import { beforeAll, describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18n from "../../i18n";
import { ActionsButton } from "../components/ActionsButton";
import { ViewBack } from "../components/ViewBack";
import { useWindowViews } from "./useWindowViews";

// The views of a window: one press in, one press back, and the keyboard with them.

const VIEWS = ["read", "actions", "payments"] as const;

function Views({ opensOn }: { opensOn?: (typeof VIEWS)[number] }) {
  const { view, depth, turnTo, setView, back, toActions } = useWindowViews(VIEWS, opensOn);
  return (
    <>
      <p role="status">{`${view} ${depth}`}</p>
      {depth > 0 && <ViewBack {...back} />}
      {view === "read" && <ActionsButton {...toActions} />}
      {view === "actions" && <button onClick={() => turnTo("payments")}>Payments</button>}
      {view === "payments" && <button onClick={() => setView("read")}>Saved</button>}
    </>
  );
}
const at = () => screen.getByRole("status").textContent;
const button = (name: string) => screen.getByRole("button", { name });

beforeAll(async () => {
  await i18n.changeLanguage("en");
});

describe("the views of a window", () => {
  it("opens to be read, and leaves the keyboard where the window put it", () => {
    render(<Views />);
    expect(at()).toBe("read 0");
    expect(document.body).toHaveFocus();
  });

  it("each press goes one further in, «‹» one back, and the keyboard follows", async () => {
    render(<Views />);
    await userEvent.click(button("Actions"));
    expect(at()).toBe("actions 1");
    expect(button("Back")).toHaveFocus();
    await userEvent.click(button("Payments"));
    expect(at()).toBe("payments 2");
    expect(button("Back")).toHaveFocus();
    await userEvent.click(button("Back"));
    expect(at()).toBe("actions 1");
    await userEvent.click(button("Back"));
    expect(at()).toBe("read 0");
    expect(button("Actions")).toHaveFocus();
  });

  it("opens on the view it is told, and can go back to the first by itself", async () => {
    render(<Views opensOn="payments" />);
    expect(at()).toBe("payments 2");
    await userEvent.click(button("Saved"));
    expect(at()).toBe("read 0");
  });
});
