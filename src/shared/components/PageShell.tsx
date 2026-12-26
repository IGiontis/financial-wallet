import { Container } from "reactstrap";
import type { ReactNode } from "react";
import styles from "../css/PageShell.module.css";

/**
 * The box every screen sits in: one shell, one width, one padding, loading state included. Uncapped on purpose: a chart is
 * easier to read the more room it has. A form or a column of prose asks for `narrow` rather than a number of its own.
 */
export function PageShell({ children, narrow, className }: { children: ReactNode; narrow?: boolean; className?: string }) {
  return <Container fluid className={`${styles.shell} ${narrow ? styles.narrow : ""} ${className ?? ""}`}>{children}</Container>;
}

export default PageShell;
