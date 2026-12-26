import { frameAddress, WIDTHS, type FrameWidth, type KitLook } from "./kitLook";
import styles from "./css/Kit.module.css";

const COLOUR = { blue: "Μπλε", gold: "Μαύρο-χρυσό" } as const;
const THEME = { light: "φωτεινό", dark: "σκοτεινό" } as const;
const WIDTH = { phone: "κινητό", desktop: "υπολογιστής" } as const;
const HEIGHT = { phone: 812, desktop: 900 } as const;

/** The page itself inside frames: a frame has a width of its own, so the phone layout is the real one on any screen. */
export function KitFrames({ tab, looks, widths, scale = 1 }: { tab: string; looks: readonly KitLook[]; widths: readonly FrameWidth[]; /** How small a desktop is drawn, to fit beside others. */ scale?: number }) {
  return widths.map((width) => (
    <div key={width} className={`${styles.frames} mb-4`}>
      {looks.map((look) => {
        const name = `${COLOUR[look.colour]} · ${THEME[look.theme]} · ${WIDTH[width]} ${WIDTHS[width]}`;
        const by = width === "desktop" ? scale : 1;
        return (
          <figure key={name} className={styles.frame}>
            <figcaption className="small fw-semibold mb-1">
              <a href={frameAddress(tab, look)} target="_blank" rel="noreferrer">
                {name}
              </a>
            </figcaption>
            <div className={styles.screen} style={{ width: WIDTHS[width] * by, height: HEIGHT[width] * by }}>
              <iframe title={name} src={frameAddress(tab, look)} loading="lazy" width={WIDTHS[width]} height={HEIGHT[width]} style={{ transform: `scale(${by})` }} />
            </div>
          </figure>
        );
      })}
    </div>
  ));
}
