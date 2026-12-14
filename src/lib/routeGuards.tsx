import { useEffect, useState } from "react";
import { Navigate, Outlet, useLocation, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Skeleton, SkeletonCard, SkeletonHeading, SkeletonRows } from "../shared/components/Skeletons";
import { PageShell } from "../shared/components/PageShell";
import { PageHeader } from "../shared/components/PageHeader";
import { useAuth } from "../shared/hooks/useAuth";
import { hadSession, rememberWelcomeName } from "./sessionHint";
import { AuthSkeleton } from "../features/auth/AuthSkeleton";
import { WelcomeSplash } from "../features/auth/WelcomeSplash";
import { finishPendingSignUpWithRetry } from "../features/auth/pendingSignUp";
import { toast } from "react-toastify";
import { useTranslation } from "react-i18next";
import { getUser } from "../firebase/firestore";
import { exchangeRateKeys } from "../shared/hooks/useCurrencyConverter";
import { isDemo } from "../demo/demoMode";
import { devSkeletonHold } from "../shared/utils/devSkeletonHold";
import { resolveDisplayName } from "../features/settings/displayName";

/**
 * Past this, the welcome goes even if the profile has not come: a slow
 * connection should see the app's frame taking shape, not a greeting.
 */
const PROFILE_WAIT_MS = 900;

/**
 * The signed-in person's profile, as the shell reads it — this only listens.
 * Never fetches (`enabled: false`): the top bar and the language sync read the
 * same document under the same key, and a third reader must not cost a read.
 * Returns whether it has arrived (or failed to).
 */
function useProfileArrived(user: { uid: string; email?: string | null; displayName?: string | null; providerData?: { providerId: string }[] } | null): boolean {
  const uid = user?.uid;
  const { data, isFetched } = useQuery({
    queryKey: exchangeRateKeys.user(uid ?? ""),
    queryFn: () => getUser(uid!),
    enabled: false,
  });
  // Kept for the next app open's welcome (see `WelcomeSplash`).
  // The same name the top bar shows (see `resolveDisplayName`).
  const name = data
    ? resolveDisplayName({
        custom: data.displayName,
        isGoogle: user?.providerData?.[0]?.providerId === "google.com",
        googleName: user?.displayName,
        firstName: data.firstName,
        lastName: data.lastName,
        username: data.username,
        email: user?.email,
      })
    : "";
  useEffect(() => {
    // Never the demo's made-up person: whoever signs in next is not her.
    if (uid && name && !isDemo()) rememberWelcomeName(name);
  }, [uid, name]);
  return isFetched || data !== undefined;
}

/** Whether `ms` have passed since `start` turned true. */
function useElapsedSince(start: boolean, ms: number): boolean {
  const [passed, setPassed] = useState(false);
  useEffect(() => {
    if (!start) return;
    const timer = window.setTimeout(() => setPassed(true), ms);
    return () => window.clearTimeout(timer);
  }, [start, ms]);
  return passed;
}

/**
 * The header each page draws, as the loader can know it before the page's code
 * has come: its title, its one-line subtitle, whether it has a «+», whether a
 * row of tabs sits at the band's foot. The longest path that fits wins.
 */
const ROUTE_HEADS: { path: string; title: string; subtitle?: string; add?: boolean; tabs?: boolean }[] = [
  { path: "/", title: "overview.title", tabs: true },
  { path: "/analytics", title: "analytics.title", subtitle: "analytics.subtitle", tabs: true },
  { path: "/transactions", title: "transactions.title", subtitle: "transactions.subtitle", add: true, tabs: true },
  { path: "/transactions/new", title: "transactions.addTransaction", subtitle: "transactions.newSubtitle" },
  { path: "/transactions/ledger", title: "ledger.title", subtitle: "ledger.subtitle", tabs: true },
  { path: "/names/payees", title: "names.pagePayees", subtitle: "names.subtitlePayees", add: true },
  { path: "/names/categories", title: "names.pageCategories", subtitle: "names.subtitleCategories", add: true },
  { path: "/incomes", title: "incomes.title", subtitle: "incomes.subtitle", add: true, tabs: true },
  { path: "/bills", title: "bills.title", subtitle: "bills.subtitle", add: true, tabs: true },
  { path: "/business", title: "business.title", subtitle: "business.subtitle", add: true, tabs: true },
  { path: "/business/manage", title: "business.tabBusinesses", subtitle: "business.manageSubtitle", add: true },
  { path: "/business/new", title: "nav.newClosing", subtitle: "business.newClosingSubtitle" },
  { path: "/planner", title: "planner.title", add: true },
  { path: "/budgets", title: "budgets.title", subtitle: "budgets.subtitle", add: true },
  { path: "/calendar", title: "nav.calendarPlanned", subtitle: "calendar.scope", tabs: true },
  { path: "/calendar/transactions", title: "nav.transactionsCalendar", subtitle: "transactions.calendarSubtitle", tabs: true },
  { path: "/goals", title: "goals.title", subtitle: "goals.subtitle", add: true, tabs: true },
  { path: "/accounts", title: "accounts.title", subtitle: "accounts.subtitle", add: true },
  { path: "/investments", title: "investments.title", subtitle: "investments.subtitle", add: true, tabs: true },
  { path: "/debts", title: "debts.title", subtitle: "debts.subtitle", add: true, tabs: true },
  { path: "/settings", title: "settings.title", subtitle: "settings.subtitle", tabs: true },
  { path: "/statement", title: "statement.pageTitle", subtitle: "statement.sectionSubtitle" },
];

const routeHead = (pathname: string) =>
  ROUTE_HEADS.filter(({ path }) => (path === "/" ? pathname === "/" : pathname === path || pathname.startsWith(`${path}/`))).sort((a, b) => b.path.length - a.path.length)[0];

/**
 * Stands in for a lazy route chunk, and for the moment the session is found.
 *
 * The page's own frame from the first paint (R52): the header band as the page
 * draws it — its title, its subtitle, its «+» (shut until the page is there),
 * the row of tabs at its foot — so the page lands into it instead of the frame
 * jumping when it comes. Only the body is a neutral outline; each page then
 * draws its own loading shape inside the same frame.
 */
export function PageLoader() {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const head = routeHead(pathname);
  return (
    <PageShell>
      {head ? (
        <PageHeader title={t(head.title)} subtitle={head.subtitle ? t(head.subtitle) : <Skeleton width={180} />} addLabel={head.add ? t(head.title) : undefined} onAdd={head.add ? () => undefined : undefined} addDisabled>
          {head.tabs && <Skeleton height={30} width={260} style={{ maxWidth: "100%" }} />}
        </PageHeader>
      ) : (
        <PageHeader title={<Skeleton width={160} />} subtitle={<Skeleton width={220} />} />
      )}
      <div aria-busy>
        <SkeletonCard className="mb-3">
          <SkeletonHeading />
          <SkeletonRows count={3} />
        </SkeletonCard>
        <SkeletonCard>
          <SkeletonHeading />
          <SkeletonRows count={4} />
        </SkeletonCard>
      </div>
    </PageShell>
  );
}

/**
 * Around the app's layout: while the session is being found, the app's frame
 * only for a device that was signed in — otherwise the form's outline — and
 * signed out, to /login before any of the app is drawn.
 *
 * A device that was signed in is also welcomed back (`WelcomeSplash`), over
 * the frame as it draws. It is `ready` to go once the session is found and the
 * profile has come — or `PROFILE_WAIT_MS` after the session — and goes within
 * the few seconds it allows itself to be read (see `WelcomeSplash`). Decided once
 * per app open: the demo and a device never signed in are not welcomed.
 *
 * Signed in, it finishes what a sign-up from the demo's dialog left to write
 * (see `pendingSignUp`) — nothing, on every other start.
 */
export function SessionGate() {
  const { t } = useTranslation();
  const { currentUser, loading } = useAuth();
  const location = useLocation();
  const [welcome] = useState(() => !!(loading && hadSession()));
  const uid = currentUser?.uid;
  const profileArrived = useProfileArrived(currentUser);
  const waitedEnough = useElapsedSince(!loading, PROFILE_WAIT_MS);

  useEffect(() => {
    // Never in the demo, whose user is a stand-in and whose page writes nothing.
    if (!uid || isDemo()) return;
    return finishPendingSignUpWithRetry(uid, () => toast.warning(t("auth.profilePending")));
  }, [uid, t]);

  const ready = !loading && (!currentUser || profileArrived || waitedEnough);
  const splash = welcome && <WelcomeSplash ready={ready} />;

  if (loading)
    return hadSession() ? (
      <>
        <Outlet />
        {splash}
      </>
    ) : (
      <AuthSkeleton />
    );
  if (!currentUser) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  return (
    <>
      <Outlet />
      {splash}
    </>
  );
}

/** Requires an authenticated user; otherwise bounces to /login. */
export function ProtectedRoute() {
  const { currentUser, loading } = useAuth();
  const location = useLocation();

  // Firebase resolves the session asynchronously even when it is cached, so
  // this branch is every cold load — rendering nothing made it a white page.
  if (loading || devSkeletonHold() === "route") return <PageLoader />;
  if (!currentUser) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  return <Outlet />;
}

/**
 * «Δικαιούχοι & κατηγορίες» was one page with two tabs under «Συναλλαγές»
 * (`/transactions/names?tab=payees|categories`). It is its own menu entry with
 * two child routes now — a section's sub-pages are child routes, never inner
 * tabs (`.claude/rules/ui.md` 2) — so an old link or bookmark is sent to the
 * page that took its tab over, carrying anything else that was in the address.
 */
export function NamesRedirect() {
  const [params] = useSearchParams();
  const page = params.get("tab") === "categories" ? "categories" : "payees";
  const rest = new URLSearchParams(params);
  rest.delete("tab");
  const query = rest.toString();
  return <Navigate to={`/names/${page}${query ? `?${query}` : ""}`} replace />;
}

/** Login/register pages — redirects away once the user is signed in. */
export function PublicOnlyRoute() {
  const { currentUser, loading } = useAuth();

  if (loading) return <AuthSkeleton />;
  if (currentUser) return <Navigate to="/" replace />;
  return <Outlet />;
}
