import { useState } from "react";
import { Modal, ModalBody, ModalHeader } from "reactstrap";
import { useTranslation } from "react-i18next";
import { ViewSwitch } from "../../../shared/components/ViewSwitch";
import { fillParts, partsTotals, type PartFill } from "../goalParts";
import type { InvestmentGoalWithStats } from "../../../shared/types/IndexTypes";
import { GoalPartsPay } from "./GoalPartsPay";
import styles from "./css/GoalParts.module.css";
import { RollingFigure } from "../../../shared/motion/RollingFigure";
import { useGrow } from "../../../shared/motion/onArrival";

/** A part's bar: solid up to its «από», lighter above it, the track up to its «έως». Shared by the sheet and the card. */
export function PartStages({ min, max, filled }: { min: number; max: number; filled: number }) {
  const share = (n: number) => (max > 0 ? `${(Math.max(Math.min(n, max), 0) / max) * 100}%` : "0%");
  return (
    <>
      <span className={styles.stageMin} style={{ width: share(Math.min(filled, min)) }} />
      {filled > min && <span className={styles.stageExtra} style={{ left: share(min), width: share(filled - min) }} />}
    </>
  );
}

const stateKey = ({ filled, reachedMin, full }: PartFill) =>
  full ? "goals.partStateFull" : reachedMin ? "goals.partStateMin" : filled > 0 ? "goals.partStateFilling" : "goals.partStateEmpty";

/**
 * A goal's parts, opened from its card: how full each is, or — full or ended — what was paid of each. Still filling but
 * with money that can already pay (`pays`), a switch between the two. A tap outside closes it, unless a payment is
 * being written.
 */
export function GoalPartsSheet({ goal, saved, pays = false, formatCurrency, onClose }: { goal: InvestmentGoalWithStats; saved: number; pays?: boolean; formatCurrency: (n: number) => string; onClose: () => void }) {
  const across = useGrow("across");
  const { t } = useTranslation();
  const [open, setOpen] = useState<string>();
  const [view, setView] = useState<"saving" | "paying">("saving");
  const filling = pays && !goal.isCompleted;
  const parts = goal.parts ?? [];
  const totals = partsTotals(parts);
  const fills = fillParts(parts, saved);

  return (
    <Modal isOpen toggle={onClose} backdrop={open ? "static" : true} centered scrollable>
      <ModalHeader toggle={onClose}>{goal.name}</ModalHeader>
      <ModalBody>
        {filling && (
          <ViewSwitch
            block
            className="mb-3"
            label={t("goals.partsTitle")}
            value={view}
            onChange={(to) => {
              setOpen(undefined);
              setView(to);
            }}
            options={[
              { id: "saving", label: t("goals.partsSaving") },
              { id: "paying", label: t("goals.partsPaying") },
            ]}
          />
        )}
        {(filling ? view === "paying" : pays) || (goal.ended && !goal.ended.to) ? (
          <GoalPartsPay goal={goal} open={open} onOpen={pays ? setOpen : undefined} onLeave={onClose} formatCurrency={formatCurrency} />
        ) : (
          <>
        <div className={styles.summary}>
          <span className="text-body-secondary">{t("goals.partsSaved")}</span>
          <b className={styles.money}>
            <RollingFigure>{formatCurrency(Math.min(saved, totals.max))}</RollingFigure> / <RollingFigure>{formatCurrency(totals.max)}</RollingFigure>
          </b>
        </div>
        <p className={styles.summaryRange}>{t("goals.partRange", { min: formatCurrency(totals.min), max: formatCurrency(totals.max) })}</p>

        <ul className={styles.list} aria-label={t("goals.partsTitle")}>
          {fills.map((fill) => {
            const { part, filled, reachedMin } = fill;
            return (
              <li key={part.id} className={`${styles.item} ${filled <= 0 ? styles.itemEmpty : ""} ${reachedMin ? styles.reached : ""}`}>
                <div className={styles.itemHead}>
                  <span className={styles.itemName}>{part.label}</span>
                  <span className={styles.money}>
                    <RollingFigure>{formatCurrency(filled)}</RollingFigure> / <RollingFigure>{formatCurrency(part.max)}</RollingFigure>
                  </span>
                </div>
                <div ref={across} className={styles.bar} aria-hidden>
                  <PartStages min={part.min} max={part.max} filled={filled} />
                  {part.min < part.max && <span className={styles.minMark} style={{ left: `${(part.min / part.max) * 100}%` }} />}
                </div>
                <div className={styles.itemMeta}>
                  <span className={styles.money}>
                    {part.min < part.max ? t("goals.partRange", { min: formatCurrency(part.min), max: formatCurrency(part.max) }) : t("goals.partFixed", { max: formatCurrency(part.max) })}
                  </span>
                  <span className={styles.state}>{t(stateKey(fill))}</span>
                </div>
              </li>
            );
          })}
        </ul>
        <p className={styles.legend}>{t("goals.partsFillRule")}</p>
        <p className={styles.legend}>{t("goals.partsLegend")}</p>
          </>
        )}
      </ModalBody>
    </Modal>
  );
}

export default GoalPartsSheet;
