import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { FiChevronRight } from "react-icons/fi";
import type { Tone } from "../../../shared/utils/tone";
import wiz from "../../../shared/css/Wizard.module.css";
import styles from "./css/TransactionReviewBody.module.css";

export interface Fact {
  label: string;
  value: string;
  /** Takes the whole row: words, not a figure. */
  wide?: boolean;
}

/** What the record is tied to — its bill, debt or goal — with the way there. */
export interface Tied {
  title: string;
  why?: string;
  /** Nowhere to go when the other side is gone: a deleted goal. */
  to?: string;
  state?: Record<string, string>;
  tone?: "goal";
}

export interface TransactionReviewBodyProps {
  icon: string;
  name: string;
  /** Under the name: the category, unless the dialog's title already says it. */
  meta?: string;
  /** With its sign. */
  amount: string;
  /** What the figure is — a review step's figure never stands alone (rule 15c). */
  amountNote?: string;
  /** Absent for money that is neither in nor out: a loan's own. */
  tone?: Tone;
  subtitle?: string;
  /** Before the name and the amount: the card (`ReviewCard`) — WHERE before HOW MUCH. */
  lead?: ReactNode;
  tied?: Tied;
  onLeave?: () => void;
  facts?: Fact[];
  fuel?: Fact[];
  notes?: string;
  foot?: { label: string; value: string };
}

function Facts({ facts }: { facts: Fact[] }) {
  // Two in a row; one left over at the end takes the whole row.
  const halves = facts.filter((f) => !f.wide);
  const alone = halves.length % 2 ? halves[halves.length - 1] : undefined;
  return (
    <dl className={styles.facts}>
      {facts.map((f) => (
        <div key={f.label} className={f.wide || f === alone ? `${styles.fact} ${styles.wide}` : styles.fact}>
          <dt>{f.label}</dt>
          <dd>{f.value}</dd>
        </div>
      ))}
    </dl>
  );
}

function TiedLine({ tied, onLeave }: { tied: Tied; onLeave?: () => void }) {
  const className = [styles.tied, tied.tone === "goal" && styles.tiedGoal, tied.to && styles.tiedLink].filter(Boolean).join(" ");
  const words = (
    <span className={styles.tiedWords}>
      {tied.title}
      {tied.why && <small>{tied.why}</small>}
    </span>
  );
  if (!tied.to) return <div className={className}>{words}</div>;
  return (
    <Link to={tied.to} state={tied.state} onClick={onLeave} className={className}>
      {words}
      <FiChevronRight size={18} aria-hidden className="flex-shrink-0" />
    </Link>
  );
}

/**
 * One transaction, read back: what it was and how much on top, once — the boxes hold only what the top does not
 * say. The record's details and the review step of a new or edited one are this same piece.
 */
export function TransactionReviewBody({ icon, name, meta, amount, amountNote, tone, subtitle, lead, tied, onLeave, facts = [], fuel = [], notes, foot }: TransactionReviewBodyProps) {
  const { t } = useTranslation();
  const boxes = notes ? [...facts, { label: t("common.notes"), value: notes, wide: true }] : facts;

  return (
    <div className={styles.body} data-tone={tone}>
      {subtitle && <p className={styles.subtitle}>{subtitle}</p>}
      {lead}
      <div className={styles.top}>
        <span className={styles.icon} aria-hidden>
          {icon}
        </span>
        <div className={styles.what}>
          <div className={styles.name}>{name}</div>
          {meta && <div className={styles.meta}>{meta}</div>}
        </div>
        <div className={styles.much}>
          <span className={styles.amount}>{amount}</span>
          {amountNote && <span className={wiz.wizSub}>{amountNote}</span>}
        </div>
      </div>
      {tied && <TiedLine tied={tied} onLeave={onLeave} />}
      {boxes.length > 0 && <Facts facts={boxes} />}
      {fuel.length > 0 && (
        <section>
          <h6 className={styles.section}>{t("transactions.view.fill")}</h6>
          <Facts facts={fuel} />
        </section>
      )}
      {foot && (
        <div className={styles.foot}>
          <span>{foot.label}</span>
          <strong>{foot.value}</strong>
        </div>
      )}
    </div>
  );
}
