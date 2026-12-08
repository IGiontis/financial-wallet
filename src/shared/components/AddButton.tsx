import { Button } from "reactstrap";
import { FiPlus } from "react-icons/fi";
import type { IconType } from "react-icons";
import styles from "../css/AddButton.module.css";

/**
 * The one «+» every page with an add uses, so the pages cannot drift apart:
 * a plain plus, the words in `aria-label` and `title` (the same words the page
 * gives `usePageAdd`, so the floating «+» says the same thing). It never
 * shrinks and never wraps; in a page's header it goes first, on the left, and
 * the title beside it is what wraps (`PageHeader`, which draws it itself).
 * Given its page's `icon` (`PAGE_ICONS`, the menu's own), it wears that with a
 * small «+» on its corner instead of the bare plus (R18, owner's «Α», 2026-12-08).
 */
export function AddButton({ label, onClick, className = "", disabled, small, icon: Icon }: { label: string; onClick: () => void; className?: string; disabled?: boolean; /** In a row of small buttons. */ small?: boolean; /** The page's icon: shown with a small «+» badge. */ icon?: IconType }) {
  const side = small ? "2rem" : "2.75rem";
  return (
    <Button
      color="primary"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      className={`flex-shrink-0 text-nowrap d-inline-flex align-items-center justify-content-center p-0 ${Icon ? styles.withIcon : ""} ${className}`}
      style={{ width: side, height: side }}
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
