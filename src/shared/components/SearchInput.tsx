import type { KeyboardEventHandler } from "react";
import { FiSearch, FiX } from "react-icons/fi";
import { useTranslation } from "react-i18next";
import styles from "./css/SearchInput.module.css";

interface SearchInputProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  /** Compact height for toolbars; default is comfortable/touch-sized. */
  size?: "sm" | "md";
  className?: string;
  /** As wide as what holds it: a window or a picker. On a page it stops at 20rem (R69). */
  block?: boolean;
  ariaLabel?: string;
  /** Enter picks the first hit in a picker (`PayeeInput`'s sheet). */
  onKeyDown?: KeyboardEventHandler<HTMLInputElement>;
}

/**
 * The single search field used across the app: magnifier on the left, a clear
 * (×) button on the right once there is text. Keeps behaviour, sizing and
 * theming consistent everywhere instead of each page rolling its own.
 */
export function SearchInput({ value, onChange, placeholder, size = "md", className = "", block = false, ariaLabel, onKeyDown }: SearchInputProps) {
  const { t } = useTranslation();
  const label = placeholder ?? t("common.search");

  return (
    <div className={`${styles.wrapper} ${size === "sm" ? styles.sm : ""} ${block ? styles.block : ""} ${className}`}>
      <FiSearch className={styles.icon} size={size === "sm" ? 14 : 16} aria-hidden />
      <input
        type="search"
        autoComplete="off"
        className={styles.input}
        value={value}
        placeholder={label}
        aria-label={ariaLabel ?? label}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={onKeyDown}
      />
      {value && (
        <button type="button" className={styles.clear} onClick={() => onChange("")} aria-label={t("common.clear")} title={t("common.clear")}>
          <FiX size={size === "sm" ? 14 : 16} />
        </button>
      )}
    </div>
  );
}
