import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation, useNavigate } from "react-router-dom";
import { useGoalTab } from "./useGoalTab";

// The tab a goal screen opens on: what the address asks for, then what this device remembers.

const at = (entries: string[], screen = "goals") =>
  renderHook(
    () => {
      const [tab, choose] = useGoalTab(screen);
      const { pathname, search } = useLocation();
      return { tab, choose, where: pathname + search, navigate: useNavigate() };
    },
    { wrapper: ({ children }) => <MemoryRouter initialEntries={entries}>{children}</MemoryRouter> },
  ).result;
const remembered = (screen = "goals") => JSON.parse(localStorage.getItem(`${screen}:tab`) ?? "null");

beforeEach(() => localStorage.clear());

describe("the tab it opens on", () => {
  it("the first time: the overview, said in the address too", async () => {
    const goals = at(["/goals"]);
    expect(goals.current.tab).toBe("overview");
    await waitFor(() => expect(goals.current.where).toBe("/goals?tab=overview"));
  });

  it("from the menu: where it was left", () => {
    localStorage.setItem("goals:tab", '"cards"');
    expect(at(["/goals"]).current.tab).toBe("cards");
  });

  it("the address wins, and is remembered", () => {
    localStorage.setItem("goals:tab", '"cards"');
    expect(at(["/goals?tab=list"]).current.tab).toBe("list");
    expect(remembered()).toBe("list");
  });

  it("the list, for someone who kept it open before there were tabs", () => {
    localStorage.setItem("goals:view", '"stacks"');
    expect(at(["/goals"]).current.tab).toBe("list");
  });

  it.each([
    ["a tab there is not", "/goals?tab=charts", undefined],
    ["something unreadable on the device", "/goals", "{cards"],
    ["something else on the device", "/goals", "7"],
  ])("%s: the overview", (_what, address, stored) => {
    if (stored) localStorage.setItem("goals:tab", stored);
    expect(at([address]).current.tab).toBe("overview");
  });

  it("each screen its own", () => {
    localStorage.setItem("goals:tab", '"list"');
    expect(at(["/investments"], "investments").current.tab).toBe("overview");
    expect(remembered()).toBe("list");
  });
});

describe("changing it", () => {
  it("goes in the address beside what is there, and on the device", () => {
    const goals = at(["/goals?tab=cards&goal=trip"]);
    act(() => goals.current.choose("list"));
    expect(goals.current.tab).toBe("list");
    expect(goals.current.where).toBe("/goals?tab=list&goal=trip");
    expect(remembered()).toBe("list");
  });

  it("«back» leaves the screen instead of stepping through the tabs", async () => {
    const goals = at(["/planner", "/goals"]);
    await waitFor(() => expect(goals.current.where).toBe("/goals?tab=overview"));
    act(() => goals.current.choose("cards"));
    act(() => goals.current.choose("list"));
    act(() => goals.current.navigate(-1));
    expect(goals.current.where).toMatch(/^\/planner/);
  });

  it("still changes where nothing can be stored", () => {
    const full = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("QuotaExceededError");
    });
    const goals = at(["/goals"]);
    act(() => goals.current.choose("cards"));
    expect(goals.current.tab).toBe("cards");
    full.mockRestore();
  });
});
