import { useState, type HTMLAttributes, type MouseEvent, type Ref } from "react";
import { useLocation } from "react-router-dom";
import { ArrivalContext } from "./onArrival";

/** What the menu opens: a section with its tabs is one page, a single person or loan (`/debts/person/…`) one of its own. */
const pageOf = (pathname: string) => (pathname.split("/").length > 3 ? pathname : pathname.split("/")[1]);

/**
 * The box of the pages. A page opened brings its figures and charts in; another tab or view of it is whole at once. What a
 * press opens afterwards, a window say, comes in again.
 */
export function PageArrival({ ref, children, ...box }: HTMLAttributes<HTMLDivElement> & { ref?: Ref<HTMLDivElement> }) {
  const { pathname, search } = useLocation();
  const tab = new URLSearchParams(search).get("tab");
  const [at, setAt] = useState({ pathname, tab, arrives: true });

  if (at.pathname !== pathname || at.tab !== tab) {
    const samePage = pageOf(at.pathname) === pageOf(pathname);
    // The page writing its own tab in the address, as it opens, is no change of tab.
    const sameTab = at.pathname === pathname && (at.tab === null || tab === null);
    setAt({ pathname, tab, arrives: samePage ? sameTab && at.arrives : true });
  }

  // Every tab and every option of a `ViewSwitch` carries `data-view`.
  const onClickCapture = (event: MouseEvent) => {
    const arrives = !(event.target as Element).closest("[data-view]");
    setAt((now) => (now.arrives === arrives ? now : { ...now, arrives }));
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
