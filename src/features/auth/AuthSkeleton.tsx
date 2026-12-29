import { Card, CardBody, Col, Container, Row } from "reactstrap";
import { Skeleton } from "../../shared/components/Skeletons";
import styles from "./css/Auth.module.css";

const choice = { borderRadius: "var(--radius-choice)" };
const button = { borderRadius: "var(--radius-button)" };
const field = { borderRadius: "var(--radius-field)" };

/** A label over its field. */
const labelled = (label: string) => (
  <>
    <Skeleton height={14} width={label} style={{ marginBottom: 8 }} />
    <Skeleton height={38} style={{ ...field, marginBottom: "1rem" }} />
  </>
);

/** The sign-in page's outline, or the sign-up's (`register`), in the page's own columns and spacing, so what replaces it moves nothing. */
export function AuthSkeleton({ register = false }: { register?: boolean }) {
  return (
    <div className={styles.page} aria-busy="true">
      <Container>
        <Row className="justify-content-center">
          <Col xs={12} sm={10} md={7} lg={5} xl={4}>
            <div className="d-flex justify-content-center mb-3">
              <Skeleton height={32} width={196} style={choice} />
            </div>

            <div className="d-flex flex-column align-items-center mb-4">
              <Skeleton height={56} width={56} style={{ borderRadius: "var(--radius-round)", marginBottom: "1rem" }} />
              <Skeleton height={20} width={120} />
              <Skeleton height={14} width={200} style={{ marginTop: 6 }} />
            </div>

            <Card className={styles.card}>
              <CardBody className="p-4 p-sm-5">
                <Skeleton height={20} width="55%" />
                <Skeleton height={14} width="70%" style={{ marginTop: 6, marginBottom: "1.5rem" }} />
                {register && (
                  <div className="small mb-3">
                    <Skeleton count={3} />
                  </div>
                )}
                <Skeleton height={44} style={button} />
                <Skeleton height={12} width="20%" style={{ margin: "1.5rem auto" }} />
                {register && (
                  <>
                    <Row>
                      <Col xs={6}>{labelled("60%")}</Col>
                      <Col xs={6}>{labelled("60%")}</Col>
                    </Row>
                    {labelled("35%")}
                  </>
                )}
                {labelled("25%")}
                {register ? (
                  <Row>
                    <Col sm={6}>{labelled("40%")}</Col>
                    <Col sm={6}>{labelled("60%")}</Col>
                  </Row>
                ) : (
                  labelled("30%")
                )}
                <Skeleton height={38} style={button} />
                <Skeleton height={14} width="60%" style={{ margin: "1.5rem auto 0" }} />
                <div className="small mt-3">
                  <Skeleton count={register ? 1 : 3} />
                </div>
              </CardBody>
            </Card>
          </Col>
        </Row>
      </Container>
    </div>
  );
}

export default AuthSkeleton;
