import type { ReactNode } from "react";
import { FiChevronDown } from "react-icons/fi";
import { useLocalStorage } from "../hooks/useLocalStorage";
import styles from "../css/Stacks.module.css";

export interface StackHead {
  /** Stable, and the key a shut stack is remembered by. */
  id: string;
  label: string;
  /** Beside the word; alone when it is the label itself. */
  icon?: string;
  /** The stack that wants reading first, in the warning colour. */
  urgent?: boolean;
  /** The year it stands under; stacks of one year come one after the other. */
  year?: number;
}

interface StackProps<G extends StackHead> {
  count: (group: G) => number;
  /** Beside the heading, at its end. */
  totals: (group: G) => ReactNode;
  /** Each stack remembers under it, on this device, whether it is shut. */
  storageKey: string;
  children: (group: G) => ReactNode;
}

function Stack<G extends StackHead>({ group, count, totals, storageKey, children }: StackProps<G> & { group: G }) {
  const [shut, setShut] = useLocalStorage<boolean>(`${storageKey}:${group.id}`, false);
  const end = totals(group);

  return (
    <section className={`${styles.stack} ${group.urgent ? styles.urgent : ""}`}>
      <button type="button" className={styles.head} onClick={() => setShut(!shut)} aria-expanded={!shut}>
        <span className={styles.headLeft}>
          <span className={`${styles.chevron} ${shut ? styles.chevronShut : ""}`}>
            <FiChevronDown size={15} />
          </span>
          {group.icon && <span className={styles.glyph}>{group.icon}</span>}
          {group.label !== group.icon && <span className={styles.title}>{group.label}</span>}
          <span className={styles.count}>{count(group)}</span>
        </span>
        {end && <span className={styles.headTotals}>{end}</span>}
      </button>
      {!shut && children(group)}
    </section>
  );
}

/** Rows in stacks that open and shut, one under the other; the ones with a year under that year's own heading. */
export function Stacks<G extends StackHead>({
  groups,
  yearTotals,
  yearAs: YearHeading = "h2",
  ...stack
}: StackProps<G> & {
  groups: G[];
  /** Beside a year, for all its stacks together. */
  yearTotals?: (groups: G[]) => ReactNode;
  /** One level under the heading the list stands in. */
  yearAs?: "h2" | "h3";
}) {
  const parts: { year?: number; groups: G[] }[] = [];
  for (const group of groups) {
    const last = parts[parts.length - 1];
    if (last && last.year === group.year) last.groups.push(group);
    else parts.push({ year: group.year, groups: [group] });
  }

  return (
    <div className={styles.parts}>
      {parts.map(({ year, groups: own }) => {
        const drawn = own.map((group) => <Stack key={group.id} group={group} {...stack} />);
        if (year === undefined) return <div key={own[0].id} className={styles.stacks}>{drawn}</div>;
        return (
          <section key={year} className={styles.stacks} aria-label={String(year)}>
            <YearHeading className={styles.year}>
              <span>{year}</span>
              {yearTotals && <span className={styles.yearTotals}>{yearTotals(own)}</span>}
            </YearHeading>
            {drawn}
          </section>
        );
      })}
    </div>
  );
}
