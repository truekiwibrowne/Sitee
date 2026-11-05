import { lazy, Suspense } from 'react';
import { AdminApp } from './admin/AdminApp';
import { DashboardApp, isDashboardPath } from './dashboard/DashboardApp';
import { useAuth } from './auth/AuthProvider';
import { SignIn } from './auth/SignIn';
import { Welcome } from './auth/Welcome';
import { WorkerApp } from './foreman/WorkerApp';
import { Splash, useSplash } from './shell/Splash';

// The office TV page has its own sign-in (an anonymous one), so it loads only on /tv.
const TvApp = lazy(() => import('./tv/TvApp').then((m) => ({ default: m.TvApp })));
const isTvPath = () => window.location.pathname.replace(/\/+$/, '') === '/tv';

export function App() {
  const { loading, user, claims } = useAuth();
  const showSplash = useSplash(loading);

  if (isTvPath()) {
    return (
      <Suspense fallback={null}>
        <TvApp />
      </Suspense>
    );
  }
  if (showSplash) return <Splash />;

  // A demo visitor stays on the sign-in screen until their sandbox is ready.
  if (!user || (user.isAnonymous && !claims)) return <SignIn />;

  if (!claims) return <Welcome />;

  // The company dashboard, a wide page for a computer (docs/DASHBOARD.md).
  if (claims.role === 'admin' && isDashboardPath()) return <DashboardApp orgId={claims.orgId} uid={user.uid} />;
  if (claims.role === 'admin') return <AdminApp orgId={claims.orgId} uid={user.uid} />;
  return <WorkerApp orgId={claims.orgId} uid={user.uid} />;
}
