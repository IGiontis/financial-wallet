import { Button } from "reactstrap";
import { FiPlus } from "react-icons/fi";
import type { IconType } from "react-icons";
import type { NavGroup } from "../utils/pageIcons";
import styles from "../css/AddButton.module.css";

/**
 * The one «+» every page with an add uses; its `label` is the words the page gives `usePageAdd`, so the floating «+» says
 * the same. It never shrinks: in a header the title beside it wraps (`PageHeader` draws it). With its page's `icon`
 * (`PAGE_ICONS`) it wears that and a small «+»; with its menu `group` (`PAGE_GROUPS`), that group's colour.
 */
export function AddButton({ label, onClick, className = "", disabled, small, icon: Icon, group }: { label: string; onClick: () => void; className?: string; disabled?: boolean; /** In a row of small buttons. */ small?: boolean; /** The page's icon: shown with a small «+» badge. */ icon?: IconType; /** The page's menu group: its colour instead of the brand's. */ group?: NavGroup }) {
  const side = small ? "2rem" : "2.75rem";
  return (
    <Button
      color="primary"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      className={`flex-shrink-0 text-nowrap d-inline-flex align-items-center justify-content-center p-0 ${Icon ? styles.withIcon : ""} ${group ? styles.grouped : ""} ${className}`}
      style={{ width: side, height: side, ...(group && ({ "--g": `var(--add-group-${group})` } as React.CSSProperties)) }}
    >
      {Icon ? (
        <>
          <Icon size={small ? 16 : 20} aria-hidden />
          <span className={styles.badge} aria-hidden>
            <FiPlus />
          </span>
        </>
      ) : (
        <FiPlus size={small ? 16 : 20} aria-hidden />
      )}
    </Button>
  );
}
