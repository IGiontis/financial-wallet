---
name: bug
description: How to fix a bug the owner reports in MyFiWallet — reproduce it in the demo, find the cause, look for the same bug in sibling pages, prove it with a failing test, fix at the cause, verify. Use whenever he says something is wrong, broken or shows a wrong figure.
---

# Fixing a reported bug

Work through it in order. Tell him in Greek, in plain words, what each step found.

## Rules that apply
- Don't commit or push. **Never change production data** — reading it to check is fine.
- One ROADMAP task at a time: when this bug is fixed and verified, report and ask «commit;»
  before starting anything else.
- **Impact first**: if the fix touches anything beyond the bug (other pages showing the same
  data, stored fields, totals, planner/overview/statistics, a decision in `docs/DECISIONS.md`),
  tell him «αυτό επηρεάζει εκείνο» with 2–3 ways to handle it and your pick, and wait.
- Money: ask before changing how money is stored or counted.

## Steps
1. **Reproduce it in the demo first** — `preview_start` "dev-emu" (http://localhost:5174, or
   [::1]:5174), at mobile 375px and desktop width. Note the exact steps and what is shown vs
   expected. If it only happens with real data, say what you saw and what you need, and ask —
   never edit his data to reproduce it. Can't reproduce? Say so; don't guess a fix.
2. **Find the cause, not the symptom** — read the code path from the screen down to the data
   (start from `docs/PROJECT_MAP.md`, `docs/DATA_FLOW.md`). Write the cause in one sentence.
   A fix that hides the symptom (a guard, a `?? 0`, a CSS override) is not a fix.
3. **Same pattern elsewhere** — Grep for the same code or mistake in sibling forms, pages and
   utils (e.g. every wizard, every list with the same row). List each place found and say
   which have the same bug.
4. **A test that FAILS on the current code** — next to the file it tests. Run it and see it
   fail for the right reason before fixing. Money bugs: reconcile the figure a second,
   independent way (`.claude/rules/money-tests.md`); use the `money-tester` agent when it is
   not trivial. Visible-only bugs with no testable logic: a before/after screenshot instead.
5. **Fix at the cause** — in every place step 3 found (or ask him if those are bigger).
   If the fix changes how something looks, not just restores it, show options first (skill
   `mockups`). Clean up what the fix orphans: unused code, CSS, locale keys (el AND en),
   tests of removed code — Grep every use before deleting.
6. **Verify** — skill `verify`: `npx tsc -b`, `npx eslint <changed paths>`,
   `npx vitest run --dir src --testTimeout=30000` (the new test now passes), and the demo at
   375px and desktop showing it fixed. Demo data: keep it working only — the demo pass is last.
7. **Docs in the same change** — whichever the fix touched (`PROJECT_MAP`, `COMPONENTS`,
   `DATABASE`, `DATA_FLOW`, `DECISIONS`); a ROADMAP item it closes → deleted there + one dated
   line at the top of `docs/archive/DONE-<year>.md`.

## Report (Greek, plain words)
- **Τι έφταιγε** — the cause in one sentence, no code.
- **Τι άλλαξε** — what he will see now, and the other places fixed in step 3.
- **Τι άλλο επηρεάζει** — other pages/figures touched, anything left for later.
- What was checked, what failed or was skipped. Then ask whether he commits.
