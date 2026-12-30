import type { Ref } from "react";
import { useTranslation } from "react-i18next";
import { FiChevronLeft } from "react-icons/fi";
import styles from "../css/ViewBack.module.css";

/** «‹» before the title of a window's second view: back to the one it came from. The window itself has a `SteadyScreens`. */
export function ViewBack({ onClick, ref }: { onClick: () => void; ref?: Ref<HTMLButtonElement> }) {
  const { t } = useTranslation();
  return (
    <button ref={ref} type="button" className={styles.back} onClick={onClick} aria-label={t("common.back")} title={t("common.back")}>
      <FiChevronLeft aria-hidden />
    </button>
  );
}
