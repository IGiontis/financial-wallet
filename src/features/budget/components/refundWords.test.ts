import type { TFunction } from "i18next";
import { describe, expect, it } from "vitest";
import { refundWords } from "./refundWords";
import type { GoalRefundAsk } from "./useGoalRefund";

// Each word with its figures: what comes back card by card, and what stays spent.
const t = ((key: string, { amount = "", card = "" }: { amount?: string; card?: string } = {}) => `${key.replace("goalRefund.", "")}(${[amount, card].filter(Boolean).join(",")})`) as unknown as TFunction;
const format = (n: number) => n.toFixed(2);
const ask = (more: object = {}) => ({ asked: true, ready: true, alreadyRead: false, lost: 0, cards: () => [], ...more }) as unknown as GoalRefundAsk;
const alpha = { id: "a", name: "Alpha", kind: "bank" };

describe("what a refund says", () => {
  it.each([
    ["all of it, on one card", { cards: () => [{ amount: 230, account: alpha }] }, "toCard(230.00,Alpha) noneStay()"],
    ["some of it: 100 back, 130 stay of the 230", { lost: 130, cards: () => [{ amount: 100, account: alpha }] }, "toCard(100.00,Alpha) stay(130.00)"],
    ["on a card and in the pocket, counted by the last reading", { alreadyRead: true, cards: () => [{ amount: 80.4, account: alpha }, { amount: 19.6, account: { id: "c", name: "Cash", kind: "cash" } }] }, "toCard(80.40,Alpha) toCash(19.60,Cash) alreadyRead() noneStay()"],
    ["with no card to name", { cards: () => [{ amount: 10, account: undefined }] }, "toYou(10.00) noneStay()"],
    ["lost", { lost: 230 }, "stay(230.00)"],
  ])("%s", (_name, more, said) => expect(refundWords(ask(more), format, t)).toBe(said));

  it("nothing while it is not answered, or not asked", () => {
    expect(refundWords(ask({ ready: false }), format, t)).toBe("");
    expect(refundWords(ask({ asked: false }), format, t)).toBe("");
  });
});
