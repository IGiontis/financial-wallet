import { useTranslation } from "react-i18next";

/**
 * Said while a debt that paid part of a goal waits for its goal and expense to
 * arrive — Save and Delete wait with it, since a change made before then would
 * not know what else it has to change. A quiet line, never an error with a
 * «try again» (rule 6): the app retries the read on its own
 * (`installQueryAutoRetry`) and the step goes on by itself when they come.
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
