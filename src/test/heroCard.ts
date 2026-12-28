import styles from "../shared/css/HeroCard.module.css";

/** The page's one big card (`HeroCard`); throws on none, and on two, which no page may have. */
export function hero(): HTMLElement {
  const cards = [...document.querySelectorAll<HTMLElement>(`.${styles.hero}`)];
  if (cards.length !== 1) throw new Error(`${cards.length} hero cards on the page`);
  return cards[0];
}

/** Its big figure, as printed. */
export const heroFigure = () => hero().querySelector(`.${styles.value}`)?.textContent;

/** How full its bar is, 0–100; undefined without one. */
export function heroBar(): number | undefined {
  const fill = hero().querySelector<HTMLElement>(`.${styles.bar} > span`);
  return fill ? parseFloat(fill.style.width) : undefined;
}
