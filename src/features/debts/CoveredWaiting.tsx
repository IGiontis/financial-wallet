import { useTranslation } from "react-i18next";

/**
 * Said while a debt that paid part of a goal waits for its goal and expense: a change made before then would not know what else
 * it has to change. A quiet line, never a «try again»: the app retries on its own (`installQueryAutoRetry`).
 */
export function CoveredWaiting() {
  const { t } = useTranslation();
  return (
    <p className="small text-body-secondary mt-2 mb-0" role="status">
      {t("debts.coveredWaiting")}
    </p>
  );
}

export default CoveredWaiting;
