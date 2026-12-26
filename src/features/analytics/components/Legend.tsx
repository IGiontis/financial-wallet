import styles from "./css/Analytics.module.css";

/** Key for a chart's series. Not recharts' own `<Legend>`: inside the fixed-height chart box it would eat the plot area. */
export function Legend({ items }: { items: { color: string; label: string }[] }) {
  return (
    <div className={styles.legend}>
      {items.map((item) => (
        <span key={item.label} className={styles.legendItem}>
          <span className={styles.swatch} style={{ background: item.color }} />
          <span className="text-break">{item.label}</span>
        </span>
      ))}
    </div>
  );
}
