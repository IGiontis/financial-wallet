import { useEffect, useRef, useState } from "react";
import { Outlet, useLocation } from "react-router-dom";

import { useLocalStorage } from "../../shared/hooks/useLocalStorage";
import { useNarrowScreen } from "../../shared/hooks/useNarrowScreen";
import { Container } from "reactstrap";
import { ArrivalContext } from "../../shared/motion/onArrival";
import { Sidebar } from "./Sidebar";
import { Topbar } from "./Topbar";
import "./css/MainLayout.css";
import { AppFooter } from "./AppFooter";
import { BillAlertPopup } from "../bills/BillAlertPopup";
import { GoalFilled } from "../budget/components/GoalFilled";
import { AddFab } from "./AddFab";
import { PageAddProvider } from "../../shared/components/PageAddProvider";
import { DataReadyProvider } from "../../shared/components/DataReadyProvider";
import { TourGate } from "../tour/TourGate";
import { PAGE_ENTER_MS, pageEnterFrames } from "./pageEnter";
import { prefersReducedMotion } from "../../shared/motion/reducedMotion";
import { NavPendingBar } from "./NavPendingBar";
import { useShellGroup } from "./useShellGroup";
import { useShownPathname } from "./usePendingNav";
import { startPagePrefetch } from "../../lib/prefetchPages";
import { TopbarTitleSlot } from "../../shared/components/TopbarTitle";
import { ChoiceSlides } from "../../shared/components/ChoiceSlides";

/** Below Bootstrap's `lg` the sidebar is a drawer behind ☰; from it up, a fixed bar. */
const DRAWER_QUERY = "(max-width: 991.98px)";

export function MainLayout() {
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  // The top bar's place for the page's title: the page's header draws into it.
  const [titleSlot, setTitleSlot] = useState<HTMLDivElement | null>(null);
  const [isCollapsed, setIsCollapsed] = useLocalStorage(
    "sidebar-collapsed",
    false,
  );
  const isDrawer = useNarrowScreen(DRAWER_QUERY);

  // Every page's code, fetched while the browser is idle, so the first tap on a page does not wait for its download. Code
  // only, no Firestore read (lib/prefetchPages.ts). Not in tests, which would load every page module for nothing.
  useEffect(() => {
    if (import.meta.env.MODE !== "test") startPagePrefetch();
  }, []);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  // Each page opens at its top. The page scrolls inside `.page-content`, not the window, so the browser's own reset on
  // navigation never reaches it.
  const pageRef = useRef<HTMLElement>(null);
  const { pathname } = useLocation();
  // The shell in the colour of the page's menu group, spreading from the tap on a change (useShellGroup.ts):
  // from the moment of the tap, as the menu marks it, not when the page arrives.
  useShellGroup(useShownPathname());
  useEffect(() => {
    if (pageRef.current) pageRef.current.scrollTop = 0;
  }, [pathname]);

  // The page's arrival, played on the same element rather than by remounting it, so nothing on the page loses its state
  // (pageEnter.ts).
  const outletRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = outletRef.current;
    if (!el || typeof el.animate !== "function") return;
    el.animate(pageEnterFrames(prefersReducedMotion()), { duration: PAGE_ENTER_MS, easing: "cubic-bezier(0.2, 0.7, 0.3, 1)" });
  }, [pathname]);

  // Open only means something where the bar is a drawer: a drawer opened on a phone-width window and then widened past `lg`
  // would otherwise keep the page inert.
  const drawerOpen = isSidebarOpen && isDrawer;

  const toggleSidebar = () => setIsSidebarOpen((prev) => !prev);
  const toggleCollapse = () => setIsCollapsed((prev) => !prev);

  // Dismissed (✕, Esc, the backdrop) the focus goes back to ☰; left through a link it stays with the page. Asked for here
  // and given once the drawer has closed: until then ☰ is inside the inert page and cannot take focus.
  const returnFocus = useRef(false);
  const closeSidebar = (dismissed: boolean) => {
    returnFocus.current = dismissed && drawerOpen;
    setIsSidebarOpen(false);
  };

  useEffect(() => {
    if (drawerOpen || !returnFocus.current) return;
    returnFocus.current = false;
    menuButtonRef.current?.focus();
  }, [drawerOpen]);

  useEffect(() => {
    if (!drawerOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      returnFocus.current = true;
      setIsSidebarOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [drawerOpen]);

  return (
    // The "sidebar-collapsed" class is what the CSS responds to. DataReadyProvider: nothing that acts on the account's data
    // opens before that data has come.
    <DataReadyProvider>
    <PageAddProvider>
      <div className={`main-layout ${isCollapsed ? "sidebar-collapsed" : ""}`}>
        {/* While a tapped page is on its way, a thin bar says the tap was heard. */}
        <NavPendingBar />
        <Sidebar
          isOpen={drawerOpen}
          onClose={closeSidebar}
          isCollapsed={isCollapsed}
          onToggleCollapse={toggleCollapse}
          isDesktop={!isDrawer}
        />

        {/* Inert behind the open drawer: Tab cannot wander off into a page the
          backdrop is covering, and a screen reader does not read it either. */}
        <div className="main-content" inert={drawerOpen}>
          <Topbar
            toggleSidebar={toggleSidebar}
            menuButtonRef={menuButtonRef}
            isDrawerOpen={drawerOpen}
            titleRef={setTitleSlot}
          />

          <TopbarTitleSlot.Provider value={titleSlot}>
          <main className="page-content" ref={pageRef}>
            <Container
              fluid
              className="py-2"
              style={{
                backgroundColor: "var(--color-background-primary)",
                display: "flex",
                flexDirection: "column",
                minHeight: "100%",
              }}
            >
              <div
                className="page-outlet"
                ref={outletRef}
                style={{ flex: 1, position: "relative" }}
              >
                {/* Every page, and what opens from it, brings its figures and charts in. */}
                <ArrivalContext value>
                  <Outlet />
                </ArrivalContext>
              </div>
              <AppFooter />
            </Container>
          </main>
          </TopbarTitleSlot.Provider>
        </div>

        {/* Every choice in a page or a dialog slides its chosen mark. */}
        <ChoiceSlides />
        {/* The bills to pay, once on arrival — here so it is there whichever page the app opens on. */}
        <BillAlertPopup />
        {/* A goal just filled, on any page: what becomes of its money. */}
        <GoalFilled />
        {/* The «+» on every page: the page's own add, or a new transaction. */}
        <AddFab />
        {/* The welcome tour, once — and again when the settings ask. */}
        <TourGate />
      </div>
    </PageAddProvider>
    </DataReadyProvider>
  );
}
