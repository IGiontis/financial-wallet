import { useTranslation } from "react-i18next";

/**
 * «Δεν άλλαξε τίποτα», said while `useFormChanged` finds nothing to save. Straight before the Save button in the footer;
 * no room taken when hidden. `unchanged-hint` is a hook for tests.
 */
export function UnchangedHint({ show, className = "" }: { show: boolean; className?: string }) {
  const { t } = useTranslation();
  if (!show) return null;
  return (
    <span className={`unchanged-hint small text-body-secondary ${className}`} role="status">
      {t("common.nothingChanged")}
    </span>
  );
}
