import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { FormFeedback, FormGroup, Label } from "reactstrap";
import { RequiredMark } from "../../shared/components/RequiredMark";
import { SelectField } from "../../shared/components/SelectField";
import { categoryLabel } from "../../shared/utils/categories";
import type { CategoryGroup } from "../../shared/utils/categoryNames";
import { similarName } from "../../shared/utils/nameMatch";
import type { CategoryUsage } from "../categories/categoryUsage";
import { groupKey, mergeTargets, planCategoryMerge, type MergeSources } from "./categoryMerge";

/** The kinds of record that carry a category, in the order they are named. */
const KINDS: [keyof CategoryUsage, string][] = [
  ["transactions", "categories.usageTransactions"],
  ["bills", "categories.usageBills"],
  ["incomes", "categories.usageIncomes"],
  ["plannerLines", "categories.usagePlannerLines"],
  ["goals", "categories.usageGoals"],
];

/** «34 συναλλαγές, 1 πάγιο…», one to a line. */
export function CategoryRecords({ of }: { of: CategoryUsage }) {
  const { t } = useTranslation();
  return (
    <ul className="mb-2 ps-3">
      {KINDS.filter(([kind]) => of[kind] > 0).map(([kind, words]) => (
        <li key={kind}>{t(words, { count: of[kind] })}</li>
      ))}
    </ul>
  );
}

/**
 * Where the records of `drop` can go — only where each of its sides has a match, similar names first — and what moving them to
 * `keepKey` does. `hiding`: `drop` is a ready one, hidden afterwards instead of deleted.
 */
export function useCategoryTarget(drop: CategoryGroup, groups: readonly CategoryGroup[], sources: MergeSources, keepKey: string, hiding = false) {
  const { t } = useTranslation();
  const choices = useMemo(() => {
    const name = (g: CategoryGroup) => categoryLabel(g.name, t);
    const alike = (g: CategoryGroup) => Number(similarName(name(g), name(drop)));
    return groups.filter((g) => mergeTargets(drop.members, g.members, hiding) !== null).sort((a, b) => alike(b) - alike(a) || name(a).localeCompare(name(b)));
  }, [groups, drop, t, hiding]);
  const keep = choices.find((g) => groupKey(g) === keepKey) ?? null;
  const plan = useMemo(() => {
    const pairs = keep && mergeTargets(drop.members, keep.members, hiding);
    return pairs && planCategoryMerge(pairs, sources, hiding);
  }, [keep, drop.members, sources, hiding]);
  return { choices, keep, plan };
}

/** How many transactions a listed category carries, both its sides. */
export const recordsOf = (group: CategoryGroup, counts: ReadonlyMap<string, number>) => group.members.reduce((sum, m) => sum + (counts.get(m.id) ?? 0), 0);

/** The field that asks for it: each choice with its transactions. */
export function CategoryTargetField({ id, label, error, choices, counts, value, invalid, onChange }: { id: string; label: string; error: string; choices: CategoryGroup[]; counts: ReadonlyMap<string, number>; value: string; invalid: boolean; onChange: (key: string) => void }) {
  const { t } = useTranslation();
  return (
    <FormGroup className="mb-0">
      <Label className="small fw-medium" for={id}>
        {label}
        <RequiredMark />
      </Label>
      <SelectField
        id={id}
        label={label}
        required
        options={[{ value: "", label: t("names.pickOne") }, ...choices.map((g) => ({ value: groupKey(g), label: categoryLabel(g.name, t), icon: g.icon, hint: t("names.records", { count: recordsOf(g, counts) }) }))]}
        value={value}
        invalid={invalid}
        onChange={onChange}
      />
      <FormFeedback>{error}</FormFeedback>
    </FormGroup>
  );
}
