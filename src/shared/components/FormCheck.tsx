import { useId, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { intlLocale } from "../../i18n";
import type { CheckChange } from "../utils/changedAnswers";
import type { Tone } from "../utils/tone";
import { RecordTop } from "./RecordTop";
import styles from "../css/FormCheck.module.css";

/** A row of the check: the answer in bold, what goes with it quieter, and the step that asked for it. */
export interface CheckRow<S extends string> {
  step: S;
  title: string;
  sub?: string;
}

/** A line of a sum or of what will happen: what, how much. */
export interface CheckLine {
  label: string;
  value: string;
  /** Under the value: what the figure is. */
  sub?: string;
  /** The line the ones above add up to. */
  total?: boolean;
  tone?: "income" | "expense";
}

interface FormCheckProps<S extends string> {
  icon: string;
  tint?: string;
  title: string;
  meta?: string;
  figure?: string;
  /** What the figure is, in a few words. */
  line?: string;
  tone?: Tone;
  /** Edit only: the answers that differ from what is stored (`changedAnswers`). */
  changes?: readonly CheckChange[];
  /** Warnings, before the rows. */
  warning?: ReactNode;
  rows?: readonly CheckRow<S>[];
  /** Back to the step that asked. Absent: a record read back, its rows are not pressed. */
  onGo?: (step: S) => void;
  /** What was left empty or answered «Όχι», each as it reads after «Χωρίς». */
  without?: readonly string[];
  /** What will happen, sums that must add up (`CheckLines`), notes. */
  children?: ReactNode;
}

const Change = ({ label, from, to }: CheckChange) => {
  const { t } = useTranslation();
  return (
    <li>
      <span>
        {label}
        <span className="visually-hidden">:</span>
      </span>
      <span className={styles.move}>
        {from !== undefined && (
          <>
            <span className="visually-hidden">{t("check.was")} </span>
            <s>{from.trim() || t("check.nothing")}</s> <span aria-hidden>→ </span>
            <span className="visually-hidden">, {t("check.now")} </span>
          </>
        )}
        <strong>{to.trim() || t("check.nothing")}</strong>
      </span>
    </li>
  );
};

/**
 * The last step of a form: what it is about to save, the important first — the record and its main figure, on an edit
 * what changes, then the rest in a few rows, each a way back to its step. What was not given is one sentence.
 * An answer that matters even as «Όχι» (not active, no money moved) is a row, never part of that sentence.
 */
export function FormCheck<S extends string>({ icon, tint, title, meta, figure, line, tone, changes = [], warning, rows = [], onGo, without = [], children }: FormCheckProps<S>) {
  const { t, i18n } = useTranslation();
  const words = (row: CheckRow<S>) => (
    <span className={styles.words}>
      <strong>{row.title}</strong>
      {row.sub && <span className={styles.sub}>{row.sub}</span>}
    </span>
  );
  return (
    <div className={styles.check} data-form-check>
      <RecordTop large icon={icon} tint={tint} name={title} meta={meta} figure={figure} line={line} tone={tone} />
      {changes.length > 0 && (
        <section className={styles.changes} aria-label={t("check.changes")}>
          <strong aria-hidden>{t("check.changes")}</strong>
          <ul>
            {changes.map((change, i) => (
              <Change key={`${change.label}-${i}`} {...change} />
            ))}
          </ul>
        </section>
      )}
      {warning}
      {rows.length > 0 && (
        <div className={styles.rows}>
          {rows.map((row, i) =>
            onGo ? (
              <button key={i} type="button" className={`${styles.row} ${styles.press}`} onClick={() => onGo(row.step)}>
                {words(row)}
                <span className={styles.go}>
                  {t("check.change")} <span aria-hidden>›</span>
                </span>
              </button>
            ) : (
              <div key={i} className={styles.row}>
                {words(row)}
              </div>
            ),
          )}
        </div>
      )}
      {without.length > 0 && (
        <p className={styles.quiet}>{t("check.without", { list: new Intl.ListFormat(intlLocale(i18n.resolvedLanguage), { type: "disjunction" }).format(without) })}</p>
      )}
      {children}
    </div>
  );
}

/** Lines that must add up, or that say what a save will do: a label and its figure, under one heading (its way back to the step is on it). */
export function CheckLines({ title, lines, onGo }: { title?: string; lines: readonly CheckLine[]; /** Back to the step these come from. */ onGo?: () => void }) {
  const { t } = useTranslation();
  const id = useId();
  return (
    <div className={styles.rows} role={title && "group"} aria-labelledby={title && id}>
      {title && (
        <div className={styles.head}>
          <span id={id}>{title}</span>
          {onGo && (
            <button type="button" className={`${styles.headGo} ${styles.press}`} onClick={onGo} aria-describedby={id}>
              {t("check.change")} <span aria-hidden>›</span>
            </button>
          )}
        </div>
      )}
      {lines.map((line, i) => (
        <div key={i} className={line.total ? `${styles.line} ${styles.total}` : styles.line} data-tone={line.tone}>
          <span>{line.label}</span>
          <span className={styles.value}>
            {line.value}
            {line.sub && <span className={styles.sub}>{line.sub}</span>}
          </span>
        </div>
      ))}
    </div>
  );
}
