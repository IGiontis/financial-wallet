import type { ComponentProps } from "react";
import { useTranslation } from "react-i18next";
import { RollingFigure } from "../../../shared/motion/RollingFigure";
import type { BillSection } from "../billSections";
import styles from "../css/BillsPage.module.css";
import { BillStrip } from "./BillStrip";

/** The bills as a list: each section's heading with its total or its note, and its rows. */
export function BillSections({ sections, ...strip }: { sections: BillSection[] } & Omit<ComponentProps<typeof BillStrip>, "bills" | "section">) {
  const { t } = useTranslation();
  const { formatCurrency } = strip;
  return (
    <>
      {sections.map((section) => (
        <div
          key={section.key}
          className={`mb-3 ${section.key === "later" || section.key === "stopped" ? styles.sectionResting : ""}`}
          data-tour={section.key === "outstanding" ? "bills-outstanding" : undefined}
        >
          {/* A note drops under its title where the two do not fit; a total stays beside it. */}
          <div className={`${styles.listSection} ${section.total === undefined ? "flex-wrap row-gap-0" : ""}`}>
            <span className={styles.listSectionTitle} style={{ color: section.tone }}>
              {section.title}
              <span className={styles.listSectionCount}>{t("bills.billCount", { count: section.bills.length })}</span>
            </span>
            {section.total !== undefined ? (
              <span className={styles.listSectionTotal} style={{ color: section.tone }}>
                <RollingFigure>{formatCurrency(section.total)}</RollingFigure>
              </span>
            ) : (
              <span className={styles.listSectionCount}>{section.note}</span>
            )}
          </div>

          <BillStrip bills={section.bills} section={section.key} {...strip} />
        </div>
      ))}
    </>
  );
}
