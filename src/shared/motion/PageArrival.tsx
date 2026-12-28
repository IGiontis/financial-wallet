import { useState, type HTMLAttributes, type MouseEvent, type Ref } from "react";
import { useLocation } from "react-router-dom";
import { ArrivalContext } from "./onArrival";

/** What the menu opens: a section with its tabs is one page, a single person or loan (`/debts/person/…`) one of its own. */
const pageOf = (pathname: string) => (pathname.split("/").length > 3 ? pathname : pathname.split("/")[1]);

/**
 * The box of the pages. A page brings its figures and charts in as it opens, and each tab and view of it the first time it
 * is opened; gone back to, they are whole at once, until the page is left. What a press opens, a window say, comes in.
 */
export function PageArrival({ ref, children, ...box }: HTMLAttributes<HTMLDivElement> & { ref?: Ref<HTMLDivElement> }) {
  const { pathname, search } = useLocation();
  const tab = new URLSearchParams(search).get("tab");
  const here = `${pathname}?${tab ?? ""}`;
  /** `seen`: the tabs and views opened since the page was. */
  const [at, setAt] = useState({ pathname, tab, seen: [here], arrives: true });

  if (at.pathname !== pathname || at.tab !== tab) {
    const seen = pageOf(at.pathname) === pageOf(pathname) ? at.seen : [];
    // The page writing its own tab in the address, as it opens, is no change of tab.
    const sameTab = at.pathname === pathname && (at.tab === null || tab === null);
    setAt({ pathname, tab, seen: [...seen, here], arrives: sameTab ? at.arrives : !seen.includes(here) });
  }

  // Every tab and every option of a `ViewSwitch` carries `data-view`. A tab with an address is settled again above.
  const onClickCapture = (event: MouseEvent) => {
    const pressed = (event.target as Element).closest("[data-view]");
    if (!pressed) return setAt((now) => (now.arrives ? now : { ...now, arrives: true }));
    const strip = pressed.parentElement!;
    const nameOf = (option: Element) => `${here} ${strip.getAttribute("aria-label")}/${option.getAttribute("data-view")}`;
    const shown = [...strip.querySelectorAll('[aria-pressed="true"], [aria-selected="true"]')].map(nameOf);
    const opened = nameOf(pressed);
    setAt((now) => {
      const seen = [...now.seen, ...shown];
      return { ...now, seen: [...seen, opened], arrives: !seen.includes(opened) };
    });
  };

  return (
    <ArrivalContext value={at.arrives}>
      <div ref={ref} onClickCapture={onClickCapture} {...box}>
        {children}
      </div>
    </ArrivalContext>
  );
}

export default PageArrival;
