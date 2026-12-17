import { lazy, Suspense } from 'react';
import { AdminApp } from './admin/AdminApp';
import { DashboardApp, isDashboardPath } from './dashboard/DashboardApp';
import { useAuth } from './auth/AuthProvider';
import { AccountAction, isAccountActionPath } from './auth/AccountAction';
import { SignIn } from './auth/SignIn';
import { Welcome } from './auth/Welcome';
import { WorkerApp } from './foreman/WorkerApp';
import { Splash, useSplash } from './shell/Splash';
import { InstallPrompt } from './shell/InstallPrompt';
import { useDeviceCheckIn } from './support/deviceCheckIn';
import { LegalPage, legalPathOf } from './legal/LegalPage';
import { ModeSwitch, useAppMode } from './shell/ModeSwitch';
import { isCompanyAdmin } from '@site-streak/shared';
import { DateOrderSync } from './shell/DateFormat';
import { useDateOrder } from './lib/dates';

// The office TV page has its own sign-in (an anonymous one), so it loads only on /tv.
const TvApp = lazy(() => import('./tv/TvApp').then((m) => ({ default: m.TvApp })));
const isTvPath = () => window.location.pathname.replace(/\/+$/, '') === '/tv';

export function App() {
  const { loading, user, claims } = useAuth();
  const showSplash = useSplash(loading);
  const [mode, setMode] = useAppMode();
  // Every screen formats dates in the person's order (lib/dates.ts): re-render when it changes.
  useDateOrder();
  // Once a day, which version and device this is (docs/BACK_OF_HOUSE.md). Not office TVs, and
  // not a demo visitor still waiting for their sandbox.
  useDeviceCheckIn(isTvPath() || (user?.isAnonymous && !claims) ? null : (user?.uid ?? null), claims);

  // The privacy policy and terms: open to everyone, signed in or not.
  if (legalPathOf(window.location.pathname)) return <LegalPage pathname={window.location.pathname} />;
  // The links in our account emails (confirm your email, set a new password): also open to everyone.
  if (isAccountActionPath()) return <AccountAction />;
  if (isTvPath()) {
    return (
      <Suspense fallback={null}>
        <TvApp />
      </Suspense>
    );
  }
  if (showSplash) return <Splash />;

  // On a phone's browser: how to put the app on the home screen (not on the wide dashboard).
  const install = <InstallPrompt />;
  // A demo visitor stays on the sign-in screen until their sandbox is ready.
  if (!user || (user.isAnonymous && !claims)) return <>{install}<SignIn /></>;

  if (!claims) return <>{install}<Welcome /></>;
  const sync = <>{install}<DateOrderSync orgId={claims.orgId} uid={user.uid} /></>;

  // The company dashboard, a wide page for a computer (docs/DASHBOARD.md).
  if (isCompanyAdmin(claims) && isDashboardPath()) return <><DateOrderSync orgId={claims.orgId} uid={user.uid} /><DashboardApp orgId={claims.orgId} uid={user.uid} /></>;
  if (claims.role === 'admin') return <>{sync}<AdminApp orgId={claims.orgId} uid={user.uid} /></>;
  // A work role with the admin tick: their own path, or the admin screens, one switch away.
  if (claims.admin) {
    const modeSwitch = <ModeSwitch mode={mode} onChange={setMode} />;
    return (
      <>
        {sync}
        {mode === 'admin' ? (
          <AdminApp orgId={claims.orgId} uid={user.uid} modeSwitch={modeSwitch} />
        ) : (
          <WorkerApp orgId={claims.orgId} uid={user.uid} modeSwitch={modeSwitch} />
        )}
      </>
    );
  }
  return (
    <>
      {sync}
      <WorkerApp orgId={claims.orgId} uid={user.uid} />
    </>
  );
}
