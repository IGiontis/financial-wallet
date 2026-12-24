import { Input } from "reactstrap";
import { ActionButton } from "../../../shared/buttons";
import { MoneyInput } from "../../../shared/components/MoneyInput";
import { useCurrencyConverter } from "../../../shared/hooks/useCurrencyConverter";
import { useTranslation } from "react-i18next";
import { FiPlus, FiX } from "react-icons/fi";
import { draftProblem, newPartDraft, partsFromDrafts, partsTotals, type GoalPartDraft } from "../goalParts";
import styles from "./css/GoalParts.module.css";
import { RequiredMark } from "../../../shared/components/RequiredMark";

/**
 * A goal written as its parts — «Σπίτι 150–200», «Lift 50–90» — each with what
 * it roughly costs, from and to; the total under them. The order they are in
 * is the order money fills them. Shared by the new-goal and edit forms.
 */
export function GoalPartsEditor({ drafts, onChange, formatCurrency, showErrors }: { drafts: GoalPartDraft[]; onChange: (next: GoalPartDraft[]) => void; formatCurrency: (n: number) => string; showErrors: boolean }) {
  const { t } = useTranslation();
  // A goal is kept in the base currency, as typed — its parts too.
  const { baseCurrency } = useCurrencyConverter();
  const written = partsFromDrafts(drafts);
  const totals = partsTotals(written);
  const noneWritten = written.length === 0;
  const set = (id: string, patch: Partial<GoalPartDraft>) => onChange(drafts.map((d) => (d.id === id ? { ...d, ...patch } : d)));

  return (
    <div className={styles.editor}>
      {drafts.map((d, i) => {
        // Nothing written in any part: an empty row is no fault of its own, but
        // the goal has no part at all — the first row says so, or Next was
        // refused with nothing on screen to say why (owner, 2026-11-30).
        const problem = showErrors ? (draftProblem(d) ?? (noneWritten && i === 0 ? "missing" : undefined)) : undefined;
        const nameBad = problem === "missing" && !d.label.trim();
        const toBad = (problem === "missing" && !(parseFloat(d.max) > 0)) || problem === "minAboveMax";
        // Two lines a part (owner's pick «Β», 2026-11-30, R04): the name has the
        // whole first line and is never cut; «από – έως» under it in the app's
        // one amount field, sign cell and all. «Από» may stay empty.
        return (
          <div key={d.id} className={styles.part}>
            <div className={styles.partName}>
              <span className={styles.partLabel}>
                {t("goals.partFor")}
                <RequiredMark />
              </span>
              <Input bsSize="sm" value={d.label} onChange={(e) => set(d.id, { label: e.target.value })} placeholder={t("goals.partPlaceholder")} aria-label={t("goals.partForN", { n: i + 1 })} aria-required invalid={nameBad} />
              <button type="button" className={styles.remove} onClick={() => onChange(drafts.length > 1 ? drafts.filter((x) => x.id !== d.id) : [newPartDraft()])} aria-label={t("goals.partRemove", { n: i + 1 })}>
                <FiX aria-hidden />
              </button>
            </div>
            <div className={styles.partAmounts}>
              <span className={styles.partLabel}>{t("goals.partFrom")}</span>
              <MoneyInput size="sm" min={0} currency={baseCurrency} placeholder="0" value={d.min} onChange={(min) => set(d.id, { min })} ariaLabel={t("goals.partFromN", { n: i + 1 })} invalid={problem === "minAboveMax"} />
              <span className={styles.partLabel}>
                {t("goals.partTo")}
                <RequiredMark />
              </span>
              <MoneyInput size="sm" min={0} currency={baseCurrency} placeholder="0" value={d.max} onChange={(max) => set(d.id, { max })} ariaLabel={t("goals.partToN", { n: i + 1 })} required invalid={toBad} />
            </div>
            {problem && <div className={styles.problem}>{t(problem === "missing" ? "goals.partMissing" : "goals.partMinAboveMax")}</div>}
          </div>
        );
      })}
      <ActionButton intent="link" size="sm" className="p-0 d-inline-flex align-items-center gap-1 text-decoration-none" onClick={() => onChange([...drafts, newPartDraft()])}>
        <FiPlus aria-hidden /> {t("goals.partAdd")}
      </ActionButton>
      <div className={styles.total}>
        <span>{t("goals.partsTotal")}</span>
        <b>{totals.min === totals.max ? formatCurrency(totals.max) : `${formatCurrency(totals.min)} – ${formatCurrency(totals.max)}`}</b>
      </div>
      {totals.max > 0 && <p className={styles.note}>{t("goals.partsTargetNote", { target: formatCurrency(totals.max), least: formatCurrency(totals.min) })}</p>}
    </div>
  );
}

export default GoalPartsEditor;
