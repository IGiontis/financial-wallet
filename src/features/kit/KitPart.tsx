import type { ReactNode } from "react";

/** One kind of piece: its name, where it is used if the name does not say it, and the piece itself. */
export function KitPart({ title, note, wide = false, children }: { title: string; note?: string; /** The whole row, on a wide screen too. */ wide?: boolean; children: ReactNode }) {
  return (
    <section className="card" aria-label={title} style={wide ? { gridColumn: "1 / -1" } : undefined}>
      <div className="card-body">
        <h2 className="stat-head">{title}</h2>
        {note && <p className="small text-body-secondary">{note}</p>}
        {children}
      </div>
    </section>
  );
}
