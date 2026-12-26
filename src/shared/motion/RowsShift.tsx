import { Component, type ReactNode } from "react";
import { motionEffectsOn } from "../hooks/useMotionEffects";
import { prefersReducedMotion } from "./reducedMotion";

const SHIFT_MS = 260;
const EASE = "cubic-bezier(0.2, 0.7, 0.3, 1)";

/** The mark every list's row carries (`motionClass`), or a `data-row` of its own. */
const markOf = (el: HTMLElement) => el.dataset.row ?? [...el.classList].find((name) => name.startsWith("mk-"));

type Props = { by: string; className?: string; children: ReactNode };
type Places = Map<string, DOMRect>;

/**
 * A list that is sorted or filtered: when `by` (the order, the filter, the words searched) changes, the rows that stay slide
 * to their new places and the ones that come fade in. Records added and deleted are `useListMotion`'s, not this one's.
 * A class, because only a class is asked for the rows' places right before the page changes.
 */
export class RowsShift extends Component<Props> {
  private box: HTMLDivElement | null = null;

  private rows() {
    const found = new Map<string, HTMLElement>();
    this.box?.querySelectorAll<HTMLElement>('[class*="mk-"], [data-row]').forEach((el) => {
      const mark = markOf(el);
      // Drawn twice (a table, and cards on a phone), only one of the two is seen.
      if (mark && !found.has(mark) && el.getClientRects().length > 0) found.set(mark, el);
    });
    return found;
  }

  getSnapshotBeforeUpdate(before: Props): Places | null {
    if (before.by === this.props.by || typeof HTMLElement.prototype.animate !== "function" || !motionEffectsOn()) return null;
    return new Map([...this.rows()].map(([mark, el]) => [mark, el.getBoundingClientRect()]));
  }

  componentDidUpdate(_before: Props, _state: unknown, places: Places | null) {
    if (!places?.size) return;
    const still = prefersReducedMotion();
    const screen = window.innerHeight;
    this.rows().forEach((el, mark) => {
      const now = el.getBoundingClientRect();
      if (now.bottom < 0 || now.top > screen) return;
      const was = places.get(mark);
      const dx = was ? was.left - now.left : 0;
      const dy = was ? was.top - now.top : 0;
      if (was && dx === 0 && dy === 0) return;
      // From beyond the screen it would only streak across it.
      if (was && !still && Math.abs(dy) < screen) el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }], { duration: SHIFT_MS, easing: EASE });
      else el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: SHIFT_MS, easing: EASE });
    });
  }

  render() {
    return (
      <div ref={(el) => void (this.box = el)} className={this.props.className}>
        {this.props.children}
      </div>
    );
  }
}

export default RowsShift;
