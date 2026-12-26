import { useTranslation } from "react-i18next";
import { usePendingLocation } from "./usePendingNav";

/**
 * A thin bar along the top while a tapped page is on its way: the old page stays until then (`usePendingLocation`), and
 * the tap must not look unheard. Fades in after a moment (MainLayout.css), so a fast page never blinks it.
 */
export function NavPendingBar() {
  const { t } = useTranslation();
  const pending = usePendingLocation();
  if (!pending) return null;
  return <div className="nav-pending-bar" role="progressbar" aria-label={t("nav.pageLoading")} aria-busy="true" />;
}
