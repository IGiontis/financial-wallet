import { Suspense, useEffect, useState } from "react";
import { Navigate, Outlet, useLocation, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Skeleton, SkeletonCard, SkeletonRows, SkeletonTabs } from "../shared/components/Skeletons";
import { routeSkeleton } from "./routeSkeletons";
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

/** Past this the welcome goes even without the profile: a slow connection should see the app's frame, not a greeting. */
const PROFILE_WAIT_MS = 900;

/**
 * Whether the signed-in person's profile has arrived (or failed to). Only listens (`enabled: false`): the top bar and
 * the language sync read the same document under the same key, and a third reader must not cost a read.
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
 * Stands in for a lazy route chunk, and while the session is found: the page's own header band and its own skeleton
 * (`ROUTE_SKELETONS`), so the page lands into the frame instead of the frame jumping.
 */
export function PageLoader() {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const [params] = useSearchParams();
  const page = routeSkeleton(pathname);
  if (!page)
    return (
      <PageShell>
        <PageHeader title={<Skeleton width={160} />} subtitle={<Skeleton width={220} />} />
        <SkeletonCard>
          <div aria-busy>
            <SkeletonRows count={4} />
          </div>
        </SkeletonCard>
      </PageShell>
    );
  return (
    <PageShell>
      <PageHeader title={t(page.title)} subtitle={page.subtitle ? t(page.subtitle) : <Skeleton width={180} />} addLabel={page.add ? t(page.title) : undefined} onAdd={page.add ? () => undefined : undefined} addDisabled>
        {page.tabs && <SkeletonTabs />}
      </PageHeader>
      <Suspense fallback={null}>{page.body({ asked: params.get("tab"), pathname })}</Suspense>
    </PageShell>
  );
}

/**
 * While the session is found: the app's frame, with the welcome over it, only for a device that was signed in — otherwise
 * the form's outline, then /login. Once signed in, finishes what a sign-up from the demo left to write (`pendingSignUp`).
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

/** `/transactions/names?tab=payees|categories` is an old address: sent to the page that took its tab over, with the rest of the query. */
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
  const { pathname } = useLocation();

  if (loading) return <AuthSkeleton register={pathname === "/register"} />;
  if (currentUser) return <Navigate to="/" replace />;
  return <Outlet />;
}
