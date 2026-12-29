import type { ReactNode } from "react";
import { Card, CardBody } from "reactstrap";

/** One card of the settings. `fill`: it is one cell of a two-column row, so it takes the cell's height and leaves the spacing to the row. */
export function SettingsSection({ title, subtitle, children, fill = false }: { title: string; subtitle?: string; children: ReactNode; fill?: boolean }) {
  return (
    <Card style={{ border: "0.5px solid var(--color-border-tertiary)", borderRadius: "var(--radius-card)", boxShadow: "none", marginBottom: fill ? 0 : "1rem", height: fill ? "100%" : undefined }}>
      <CardBody style={{ padding: "1.5rem" }}>
        <div style={{ marginBottom: "1.25rem" }}>
          <p style={{ fontWeight: 500, fontSize: "var(--fs-lead)", margin: 0, color: "var(--color-text-primary)" }}>{title}</p>
          {subtitle && <p style={{ fontSize: "var(--fs-text)", color: "var(--color-text-secondary)", margin: 0 }}>{subtitle}</p>}
        </div>
        {children}
      </CardBody>
    </Card>
  );
}
