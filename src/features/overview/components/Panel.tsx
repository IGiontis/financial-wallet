import type { ReactNode } from "react";
import { Card, CardBody } from "reactstrap";
import { Skeleton } from "../../../shared/components/Skeletons";
import styles from "../pages/css/OverviewPage.module.css";

/** A card with a small heading, the building block of every tab. */
export function Panel({ title, action, children }: { title?: ReactNode; action?: ReactNode; children?: ReactNode }) {
  return (
    <Card className="mb-0">
      <CardBody className="p-3">
        {(title || action) && (
          <div className="d-flex justify-content-between align-items-baseline mb-2 gap-2">
            {title && <span className={styles.panelTitle}>{title}</span>}
            {action}
          </div>
        )}
        {children}
      </CardBody>
    </Card>
  );
}

/** A `Panel` whose rows have not come yet; its title too, when it says how many there are. */
export function PanelSkeleton({ title = <Skeleton width={120} />, action, children }: { title?: ReactNode; action?: ReactNode; children?: ReactNode }) {
  return (
    <Panel title={title} action={action}>
      {children}
    </Panel>
  );
}
