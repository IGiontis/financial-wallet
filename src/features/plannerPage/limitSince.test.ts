import { describe, expect, it } from "vitest";
import { buildPlan, type BudgetLine } from "./plannerUtils";
import { cleanLines, lineFromDraft } from "./plannerInputs";
import type { Transaction } from "../../shared/types/IndexTypes";

// [planner:limit]: a limit written during a month shares it over the days from that one on. Every figure is worked out here
// by counting those days one by one.

const round2 = (n: number) => Math.round(n * 100) / 100;
const OPENING = 1000;
const dec = (date: number, hour = 10) => new Date(2026, 11, date, hour);
const ski = (over: Partial<BudgetLine> = {}): BudgetLine => ({ id: "ski", label: "Σκι", amount: 200, kind: "expense", categoryIds: ["ski"], ...over });
const spend = (date: number, amount: number): Transaction => ({ id: `t${date}`, userId: "u", type: "expense", amount, categoryId: "ski", description: "", date: dec(date), createdAt: dec(date), updatedAt: dec(date) }) as Transaction;
const planOn = (now: Date, line: BudgetLine, spent: Transaction[] = [], openingBalance = OPENING) =>
  buildPlan({ bills: [], goals: [], incomes: [], lines: [line], now, horizon: 2, openingBalance, actuals: { transactions: spent, debts: [], overrides: {} } });
const keptOn = (now: Date, line: BudgetLine, spent: Transaction[] = []) => planOn(now, line, spent).rows[0].kept;

describe("a limit written during the month", () => {
  it("keeps all of it that day, then its share of the days to come", () => {
    // 27, 28, 29, 30, 31: five days of 40.
    expect([27, 28, 29, 30, 31].map((d) => keptOn(dec(d), ski({ since: "2026-12-27" })))).toEqual([200, 160, 120, 80, 40]);
    // As it was, over the 31 days: 200 × 5 / 31.
    expect(keptOn(dec(27), ski())).toBe(32.26);
  });

  it("whichever day it was written, the days counted one by one", () => {
    for (let written = 1; written <= 31; written++)
      for (let day = written; day <= 31; day++) {
        let days = 0;
        let left = 0;
        for (let d = written; d <= 31; d++) {
          days++;
          if (d >= day) left++;
        }
        const line = ski({ since: `2026-12-${String(written).padStart(2, "0")}` });
        expect(keptOn(dec(day), line)).toBe(round2((200 * left) / days));
        // And that is what the month ends with less, whatever the hour.
        const plan = planOn(dec(day, 23), line);
        expect(round2(plan.daily.balance[31 - day])).toBe(round2(OPENING - (200 * left) / days));
      }
  });

  it("what was spent before it was written is of the limit too, as «Προϋπολογισμοί» has it", () => {
    expect(keptOn(dec(27), ski({ since: "2026-12-27" }), [spend(5, 150)])).toBe(50);
    expect(keptOn(dec(27), ski({ since: "2026-12-27" }), [spend(5, 230)])).toBe(0);
    // On the 29th 120 could be kept, but only 90 are left.
    expect(keptOn(dec(29), ski({ since: "2026-12-27" }), [spend(28, 110)])).toBe(90);
  });

  it("only in the month it was written: the next ones, and an unreadable or later day, count from the 1st", () => {
    const january = new Date(2027, 0, 27, 10);
    expect(keptOn(january, ski({ since: "2026-12-27" }))).toBe(32.26);
    for (const since of ["2026-12-30", "2025-12-27", "", "x"]) expect(keptOn(dec(27), ski({ since }))).toBe(32.26);
    // The month after is charged whole either way.
    const [now, before] = [ski({ since: "2026-12-27" }), ski()].map((line) => planOn(dec(27), line).daily.balance);
    expect(round2(now[4] - now[35])).toBe(200);
    expect(round2(before[4] - before[35])).toBe(200);
  });
});

describe("a season's limit written during a month", () => {
  it("of that month: its share from the day on; of the next one: nothing now, then whole", () => {
    const end = (line: BudgetLine, now: Date, to: Date) => round2(OPENING - planOn(now, line).daily.balance[Math.round((to.getTime() - new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()) / 86_400_000)]);
    const [newYear, january] = [new Date(2026, 11, 31), new Date(2027, 0, 31)];
    const december = ski({ since: "2026-12-27", from: "2026-12", to: "2026-12" });
    expect([end(december, dec(28), newYear), end(december, dec(28), january)]).toEqual([160, 160]);
    const later = ski({ since: "2026-12-27", from: "2027-01", to: "2027-01" });
    expect([end(later, dec(28), newYear), end(later, dec(28), january)]).toEqual([0, 200]);
    // Back a year later, the winter counts from its 1st: 200 × 5 / 31.
    expect(end(ski({ since: "2026-12-27", from: "2026-12", yearly: true }), new Date(2027, 11, 27, 10), new Date(2027, 11, 31))).toBe(32.26);
  });
});

describe("the day it was written, as stored", () => {
  const draft = { label: "Σκι", amount: "200", categoryIds: ["ski"] };

  it("is today for a new line, and stays through a correction", () => {
    const line = lineFromDraft(draft, "—", [], dec(27));
    expect(line.since).toBe("2026-12-27");
    expect(lineFromDraft({ ...draft, id: line.id, amount: "250" }, "—", [line], dec(30))).toMatchObject({ amount: 250, since: "2026-12-27" });
    expect(cleanLines([line])).toEqual([line]);
  });

  it("is not made up for a line stored without one", () => {
    expect(lineFromDraft({ ...draft, id: "ski" }, "—", [ski()], dec(30))).not.toHaveProperty("since");
  });
});
