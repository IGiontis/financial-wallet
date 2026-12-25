import { useTranslation } from "react-i18next";
import type { EmptyCards } from "./useEmptyCards";

/**
 * Under the cards, while one is shut for having nothing left: why, and the way
 * to pay an older day from it — left out (`fixed`) where the day changes nothing.
 */
export function EmptyCardsLine({ empty, fixed = false }: { empty: EmptyCards; fixed?: boolean }) {
  const { t } = useTranslation();
  if (!empty.some) return null;
  return (
    <p className="small text-body-secondary mt-2 mb-0" role="status">
      {t(empty.opened ? "accounts.emptyOpened" : "accounts.emptyShut")}{" "}
      {!empty.opened && !fixed && (
        <button type="button" className="btn btn-link btn-sm p-0 align-baseline" onClick={empty.openAll}>
          {t("accounts.emptyOpen")}
        </button>
      )}
    </p>
  );
}
