import { Label } from "reactstrap";
import { useTranslation } from "react-i18next";
import { RequiredMark } from "../../shared/components/RequiredMark";
import { SelectField } from "../../shared/components/SelectField";
import { YesNoChoice } from "../../shared/components/YesNoChoice";
import type { Category, InvestmentGoal } from "../../shared/types/IndexTypes";
import { categoryLabel } from "../../shared/utils/categories";
import { offeredCategories } from "../../shared/utils/categoryPresets";
import styles from "./css/DebtsPage.module.css";

interface DebtGoalQuestionProps {
  goals: InvestmentGoal[];
  /** The expense categories. */
  categories: Category[];
  answer: boolean | undefined;
  onAnswer: (yes: boolean | undefined) => void;
  /** The goal named so far. */
  goal: InvestmentGoal | undefined;
  onGoal: (id: string) => void;
  category: string;
  onCategory: (id: string) => void;
  /** The category the expense takes when none is picked. */
  fallback: string;
  /** «Επόμενο» was pressed: what is missing says so. */
  tried: boolean;
}

/** «Πήγε σε στόχο;», for money borrowed that reached no card: which goal, and the category of the expense it writes. */
export function DebtGoalQuestion({ goals, categories, answer, onAnswer, goal, onGoal, category, onCategory, fallback, tried }: DebtGoalQuestionProps) {
  const { t } = useTranslation();

  return (
    <div className={styles.toGoal}>
      <YesNoChoice
        required
        question={t("debts.toGoalAsk")}
        value={answer}
        onChange={onAnswer}
        yesLabel={t("debts.toGoalYes")}
        noLabel={t("debts.toGoalNo")}
        className="mb-0"
      >
        <Label className="small fw-medium" for="debt-goal">
          {t("debts.toGoalWhich")}
          <RequiredMark />
        </Label>
        {/* Nothing chosen in advance: the reader names the goal. */}
        <SelectField
          id="debt-goal"
          size="sm"
          label={t("debts.toGoalWhich")}
          required
          options={goals.map((g) => ({ value: g.id, label: g.name, icon: g.icon ?? "🎯" }))}
          value={goal?.id ?? ""}
          onChange={onGoal}
          invalid={tried && !goal}
          placeholder={t("debts.toGoalPick")}
        />
        {tried && !goal && <div className="invalid-feedback d-block">{t("debts.toGoalNeeded")}</div>}
        {goal && (
          <>
            <Label className="small fw-medium mt-2" for="debt-goal-category">
              {t("debts.toGoalCategory")}
            </Label>
            {/* Nothing chosen in advance: left empty, the expense goes where the goal's
                own category says at save — and the review says so. */}
            <SelectField
              id="debt-goal-category"
              size="sm"
              label={t("debts.toGoalCategory")}
              options={[{ value: "", label: t("debts.toGoalCategoryNone", { fallback }) }, ...offeredCategories(categories, [category]).map((c) => ({ value: c.id, label: categoryLabel(c.name, t), icon: c.icon }))]}
              value={category}
              onChange={onCategory}
            />
            <p className="small text-body-secondary mb-0 mt-2">{t("debts.toGoalHint", { goal: goal.name })}</p>
          </>
        )}
      </YesNoChoice>
      {tried && answer === undefined && <div className="invalid-feedback d-block mt-2">{t("debts.addWizard.answerNeeded")}</div>}
    </div>
  );
}
