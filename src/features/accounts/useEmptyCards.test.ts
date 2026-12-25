import { act, renderHook } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { useEmptyCards } from "./useEmptyCards";

vi.mock("./useMoneyAccounts", () => {
  const accounts = ["a", "b", "c"].map((id) => ({ id, name: id, kind: "bank", main: id === "a" }));
  const latest = { at: new Date(2026, 9, 12), checkIn: { id: "r", at: "2026-10-12", amounts: { a: 0, b: 0 } } };
  return { useMoneyAccounts: () => ({ accounts, latest, transactions: [] }) };
});

const holds = { a: 0, b: 0, c: 0 };
const shut = (args: Partial<Parameters<typeof useEmptyCards>[0]> = {}) => {
  const { result } = renderHook(() => useEmptyCards({ leaves: true, holds, ...args }));
  return { result, ids: () => ["a", "b", "c"].filter((id) => result.current.shut(id)) };
};

it("shuts the ones read at nothing, never one no reading knows", () => expect(shut().ids()).toEqual(["a", "b"]));
it("shuts none where no money leaves", () => expect(shut({ leaves: false }).ids()).toEqual([]));
it("keeps the chosen one open", () => expect(shut({ chosen: "b" }).ids()).toEqual(["a"]));
it("a correction's record that names no card was paid from the main one", () => expect(shut({ replaces: {} }).ids()).toEqual(["b"]));
it("a correction's deleted card opens nothing in its place", () => expect(shut({ replaces: { accountId: "gone" } }).ids()).toEqual(["a", "b"]));
it("opens all when asked, and still says some are empty", () => {
  const { result, ids } = shut();
  act(() => result.current.openAll());
  expect(ids()).toEqual([]);
  expect(result.current).toMatchObject({ some: true, opened: true });
});
