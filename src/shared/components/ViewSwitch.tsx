import type { CSSProperties, ReactNode } from "react";
import type { IconType } from "react-icons";
import styles from "../css/ViewSwitch.module.css";

export interface ViewSwitchOption<T extends string> {
  id: T;
  label: string;
  icon?: IconType;
  /**
   * What it shows on the narrowest phones in place of its icon and name, «📅7» for a week; the name stays for screen
   * readers and the tooltip. Only with `short` on every option.
   */
  short?: ReactNode;
}

/**
 * Two or three ways of laying out the same rows. Deliberately quieter than a page's own tabs, which change what the page
 * is about. `stackOnPhone` is for several views: on a phone it fills its row, each option its icon above its name — up to
 * four on one row, more on two even rows, never a sideways scroll. `block` stretches it across its row.
 */
export function ViewSwitch<T extends string>({
  label,
  options,
  value,
  onChange,
  stackOnPhone,
  block,
  className,
  "data-tour": tourMark,
}: {
  label: string;
  options: readonly ViewSwitchOption<T>[];
  value: T;
  onChange: (value: T) => void;
  stackOnPhone?: boolean;
  block?: boolean;
  className?: string;
  /**
   * A mark for the demo's guided tour (`demo/guidedTour`): a step whose element shows in only one of these views presses
   * that option, found by its `data-view`, before pointing.
   */
  "data-tour"?: string;
}) {
  return (
    <div
      className={`${styles.switch} ${block ? styles.block : ""} ${stackOnPhone ? styles.stack : ""} ${options.every((o) => o.short) ? styles.tiny : ""} ${className ?? ""}`}
      style={stackOnPhone ? ({ "--stack-columns": options.length <= 4 ? options.length : Math.ceil(options.length / 2) } as CSSProperties) : undefined}
      role="group"
      aria-label={label}
      data-tour={tourMark}
    >
      {options.map(({ id, label: name, icon: Icon, short }) => (
        <button
          key={id}
          type="button"
          data-view={id}
          className={`${styles.option} ${value === id ? styles.on : ""}`}
          aria-pressed={value === id}
          title={short ? name : undefined}
          onClick={() => onChange(id)}
        >
          {Icon && <Icon size={13} aria-hidden />}
          <span className={styles.name}>{name}</span>
          {short && (
            <span className={styles.short} aria-hidden>
              {short}
            </span>
          )}
        </button>
      ))}
    </div>
  );
}

export default ViewSwitch;
