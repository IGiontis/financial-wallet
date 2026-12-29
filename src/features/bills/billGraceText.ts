import type { TFunction } from "i18next";

/** «μένουν 15 ημέρες»: what is left to pay a bill past its due day, inside its grace days. The same words everywhere it shows. */
export const graceLeftText = (days: number, t: TFunction): string => (days === 0 ? t("bills.graceLastDay") : t("bills.graceLeft", { count: days }));
