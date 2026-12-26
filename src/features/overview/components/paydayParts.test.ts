import { beforeAll, describe, expect, it } from "vitest";
import i18n from "../../../i18n";
import { OUTGOING_COLOURS, moneyOrigin } from "./paydayParts";

// The line under «the money you have»: a subtraction only when there is one, and its two figures.

const money = (n: number) => `€${n.toFixed(2)}`;
const origin = (from: { source?: "readings"; banks?: number; inGoals: number }) => moneyOrigin(i18n.t, { ...from, formatCurrency: money });

beforeAll(async () => {
  await i18n.changeLanguage("en");
});

describe("where the money comes from", () => {
  it("the banks less what is in goals, written out", () => {
    expect(origin({ source: "readings", banks: 13660, inGoals: 5610 })).toBe("Banks €13660.00 − €5610.00 in goals");
  });

  it("the banks alone when no goal holds any of it", () => {
    expect(origin({ source: "readings", banks: 13660, inGoals: 0 })).toBe("What your banks and cash hold");
  });

  it("no sum with a figure missing", () => {
    expect(origin({ source: "readings", inGoals: 5610 })).toBe("What your banks and cash hold");
  });

  it("empty banks are still a figure", () => {
    expect(origin({ source: "readings", banks: 0, inGoals: 50 })).toBe("Banks €0.00 − €50.00 in goals");
  });

  it("before any reading: the records, goals or not", () => {
    expect(origin({ inGoals: 0 })).toBe("Everything you have recorded, netted off");
    expect(origin({ banks: 100, inGoals: 50 })).toBe("Everything you have recorded, netted off");
  });
});

it("a colour stands for one kind of outgoing only", () => {
  const colours = Object.values(OUTGOING_COLOURS);
  expect(new Set(colours).size).toBe(colours.length);
});
