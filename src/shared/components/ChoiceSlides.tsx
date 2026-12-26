import { useEffect } from "react";
import segmented from "../css/Segmented.module.css";
import viewSwitch from "../css/ViewSwitch.module.css";

/** Each kind of choice group: the group, and its chosen option. */
const KINDS = [
  { group: segmented.group, chosen: segmented.active, skip: [segmented.owe, segmented.lend] },
  { group: viewSwitch.switch, chosen: viewSwitch.on, skip: [] as string[] },
];

/** The selector of a CSS module's class, which is several names where it `composes` another. */
const selector = (classes: string) => classes.split(" ").map((name) => `.${name}`).join("");

/** Puts a group's sliding mark under its one chosen option; none where several (or none) are chosen. */
function place(group: HTMLElement, chosenClass: string, skip: string[]) {
  const chosen = group.querySelectorAll<HTMLElement>(selector(chosenClass));
  const on = chosen.length === 1 ? chosen[0] : undefined;
  // A two-way question coloured by its meaning (owed red, lent green) keeps its own fill.
  if (!on || skip.some((cls) => cls && on.classList.contains(cls))) {
    delete group.dataset.slide;
    return;
  }
  const box = group.getBoundingClientRect();
  const it = on.getBoundingClientRect();
  const next = {
    "--slide-x": `${it.left - box.left - group.clientLeft + group.scrollLeft}px`,
    "--slide-y": `${it.top - box.top - group.clientTop + group.scrollTop}px`,
    "--slide-w": `${it.width}px`,
    "--slide-h": `${it.height}px`,
  };
  for (const [name, value] of Object.entries(next)) if (group.style.getPropertyValue(name) !== value) group.style.setProperty(name, value);
  if (!group.dataset.slide) {
    // Arriving, it is simply there; from then on it slides.
    group.dataset.slide = "still";
    window.setTimeout(() => {
      if (group.dataset.slide === "still") group.dataset.slide = "on";
    }, 50);
  }
}

/**
 * Every choice inside a page or a form — the segmented control, the view and
 * density switches — moves its chosen mark: it slides from the old option to
 * the new one, as the page's tabs do. Mounted once (`MainLayout`); it finds the groups itself,
 * dialogs included, so a new one slides with no code of its own. Where
 * several options can be chosen at once, the colours fade instead.
 */
export function ChoiceSlides() {
  useEffect(() => {
    // A timer, not an animation frame: frames stop in a hidden window, and the mark must still be placed.
    let timer = 0;
    const sweep = () => {
      timer = 0;
      for (const kind of KINDS) for (const group of document.querySelectorAll<HTMLElement>(selector(kind.group))) place(group, kind.chosen, kind.skip);
    };
    const later = () => {
      if (!timer) timer = window.setTimeout(sweep, 0);
    };
    const watch = new MutationObserver(later);
    watch.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["class", "aria-pressed", "aria-checked"] });
    window.addEventListener("resize", later);
    sweep();
    return () => {
      watch.disconnect();
      window.removeEventListener("resize", later);
      if (timer) window.clearTimeout(timer);
    };
  }, []);
  return null;
}
