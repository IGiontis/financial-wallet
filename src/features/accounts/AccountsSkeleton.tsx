import { useTranslation } from "react-i18next";
import { FiEdit2, FiRefreshCw, FiRepeat } from "react-icons/fi";
import { Card, CardBody, Col, Row } from "reactstrap";
import { ActionButton } from "../../shared/buttons";
import { HeroSkeleton } from "../../shared/components/HeroCard";
import { Skeleton, SkeletonRows } from "../../shared/components/Skeletons";
import { bar } from "../../shared/utils/skeletonBar";
import { NoCard } from "./BankCard";
import styles from "./css/AccountsPage.module.css";
import cardStyles from "./css/BankCard.module.css";

// «Τράπεζες & μετρητά» until the accounts come. The route loader draws it too (`lib/routeSkeletons`), so nothing here may
// load the page.

export function AccountsSkeleton() {
  const { t } = useTranslation();
  return (
    <Row className="g-3" aria-busy>
      <Col lg={7}>
        <HeroSkeleton bar="alone" note lines={2} className="mb-3" label={t("accounts.sumAvailable")} />
        <Card className="mb-3">
          <CardBody className="p-3">
            <div className={`d-flex justify-content-between align-items-center ${styles.listHead}`}>
              <span className="small fw-semibold">{bar(130)}</span>
              <ActionButton intent="link" size="sm" className="p-0 text-decoration-none" disabled>
                <FiEdit2 size={13} className="me-1" aria-hidden />
                {t("accounts.manage")}
              </ActionButton>
            </div>
            <div className={cardStyles.grid}>
              {[0, 1, 2].map((i) => (
                <Skeleton key={i} inline containerClassName="d-grid" height="auto" style={{ aspectRatio: "1.586", borderRadius: "var(--radius-card)" }} />
              ))}
              <NoCard title={`+ ${t("accounts.add")}`} hint={t("accounts.addHint")} />
            </div>
          </CardBody>
        </Card>
      </Col>
      <Col lg={5}>
        <div className="d-flex gap-2 mb-3">
          <ActionButton intent="confirm" className="flex-grow-1 fw-semibold" disabled>
            <FiRefreshCw size={17} className="me-2" aria-hidden />
            {t("accounts.update")}
          </ActionButton>
          <ActionButton intent="accent" className="flex-shrink-0 fw-semibold" disabled>
            <FiRepeat size={16} className="me-2" aria-hidden />
            {t("transactions.transfer.title")}
          </ActionButton>
        </div>
        <Card className="mb-3">
          <CardBody className="pt-2 pb-2 px-3">
            <div className="small fw-semibold text-body-secondary pt-1 pb-1">{t("accounts.history")}</div>
            <SkeletonRows icon={false} count={2} />
          </CardBody>
        </Card>
        <Card className="mb-3">
          <CardBody>
            <div className="stat-head">{t("cushion.title")}</div>
            <p className="small text-body-secondary mb-2">{t("cushion.question")}</p>
            <div style={{ fontSize: "var(--fs-lead)" }}>{bar("45%")}</div>
            <div className="small mt-2">
              <Skeleton count={3} />
            </div>
          </CardBody>
        </Card>
      </Col>
    </Row>
  );
}
