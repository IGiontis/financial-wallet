import { useTranslation } from "react-i18next";

/**
 * What a page shows when its data has still not come after `SKELETON_MAX_MS` (`usePageLoad` → `"waiting"`): one quiet line.
 * It claims neither that something failed nor that there is nothing; retries go on silently.
 */
export function PageWaiting({ className = "" }: { className?: string }) {
  const { t } = useTranslation();
  return (
    <p role="status" data-page-waiting className={`text-center text-body-secondary mb-0 py-5 ${className}`} style={{ fontSize: "var(--fs-text)" }}>
      {t("common.pageWaiting")}
    </p>
  );
}

export default PageWaiting;
