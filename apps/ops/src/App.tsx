import { useEffect, useState, type ReactNode } from 'react';
import { GoogleAuthProvider, onAuthStateChanged, signInWithEmailAndPassword, signInWithPopup, signOut, type User } from 'firebase/auth';
import { httpsCallable } from 'firebase/functions';
import { DEMO_PEOPLE, STAFF_DEV_EMAIL } from '@site-streak/shared';
import { auth, functions, usingEmulators } from './firebase';
import { AccountsPage } from './Accounts';
import { AppMapPage } from './MapPage';
import { CostsPage } from './Costs';
import { CompaniesPage } from './Companies';
import { DevicesPage } from './Devices';
import { TicketsPage } from './Tickets';
import { WebsitePage } from './Website';
import { StorageWarnings, UsagePage, useUsageDays } from './Usage';
import { ghost, primary } from './ui';

// The back-of-house tool (docs/BACK_OF_HOUSE.md). Only people with the `staff` claim get past
// the door. The claim is given by the claimStaff Cloud Function, and only to signed-in Google
// accounts on the staff list (STAFF_EMAILS, set on the server). Firestore rules check it too.

type Gate = { state: 'loading' } | { state: 'out' } | { state: 'checking'; user: User } | { state: 'denied'; user: User; why: string } | { state: 'in'; user: User };

/** Signed in: has the staff claim, or can get it from claimStaff. */
async function checkStaff(user: User): Promise<string | null> {
  if ((await user.getIdTokenResult()).claims.staff === true) return null;
  try {
    await httpsCallable(functions, 'claimStaff')();
  } catch (err) {
    return err instanceof Error ? err.message : 'Not on the staff list.';
  }
  // Fetch a fresh token with the new claim.
  return (await user.getIdTokenResult(true)).claims.staff === true ? null : 'Not on the staff list.';
}

function useGate(): Gate {
  const [gate, setGate] = useState<Gate>({ state: 'loading' });
  useEffect(
    () =>
      onAuthStateChanged(auth, (user) => {
        if (!user) return setGate({ state: 'out' });
        setGate({ state: 'checking', user });
        void checkStaff(user).then((why) => setGate(why ? { state: 'denied', user, why } : { state: 'in', user }));
      }),
    [],
  );
  return gate;
}

function Centered({ children }: { children: ReactNode }) {
  return (
    <main className="p-6">
      <div className="flex max-w-sm flex-col gap-3">{children}</div>
    </main>
  );
}

function Title() {
  return <h1 className="font-semibold">Site Streak · back of house</h1>;
}

function SignIn() {
  const [error, setError] = useState<string | null>(null);
  const run = (p: Promise<unknown>) => p.catch((err: unknown) => setError(err instanceof Error ? err.message : 'Couldn’t sign in.'));
  return (
    <Centered>
      <Title />
      <p className="text-muted">Staff only. Sign in with the Google account on the staff list.</p>
      <button type="button" className={primary} onClick={() => void run(signInWithPopup(auth, new GoogleAuthProvider()))}>
        Sign in with Google
      </button>
      {usingEmulators && (
        <div className="flex flex-col gap-2 border-t border-line pt-3">
          <p className="text-muted">Emulator only</p>
          <button type="button" className={ghost} onClick={() => void run(signInWithEmailAndPassword(auth, STAFF_DEV_EMAIL, 'site-streak-dev'))}>
            Sign in as staff
          </button>
          <button type="button" className={ghost} onClick={() => void run(signInWithEmailAndPassword(auth, DEMO_PEOPLE.find((p) => p.role === 'admin')!.email, 'site-streak-dev'))}>
            Sign in as a company admin (not staff)
          </button>
        </div>
      )}
      {error && <p className="text-bad">{error}</p>}
    </Centered>
  );
}

const PAGES = [
  { path: '/', label: 'Overview', step: 0, built: true, about: '' },
  { path: '/tickets', label: 'Support tickets', step: 2, built: true, about: 'Every ticket from the app: filter, link the same problem, set status, and reply in the app and by email.' },
  { path: '/usage', label: 'Usage', step: 5, built: true, about: 'Active people and companies, reports sent, sign-ups and retention, counted once a day.' },
  { path: '/devices', label: 'Versions & devices', step: 4, built: true, about: 'App versions in use, iPhone, Android and computers, and time zones and countries.' },
  { path: '/companies', label: 'Companies', step: 6, built: true, about: 'Every company, read-only, with each look logged.' },
  { path: '/map', label: 'App map', step: 7, built: true, about: 'Every screen in the app, who sees it, and what each button does.' },
  { path: '/website', label: 'Website', step: 8, built: true, about: 'Visits to sitestreak.app from Cloudflare Web Analytics: by day, pages, where people came from, countries and devices.' },
  { path: '/accounts', label: 'Accounts', step: 9, built: true, about: 'Every outside service Site Streak runs on and the login used for each. Never passwords or keys.' },
  { path: '/costs', label: 'Costs', step: 10, built: true, about: 'What Site Streak costs to run, against the launch and first-year budgets, in NZ$. Never card or bank details.' },
] as const;
type Page = (typeof PAGES)[number];

function usePath() {
  const [path, setPath] = useState(window.location.pathname);
  useEffect(() => {
    const on = () => setPath(window.location.pathname);
    window.addEventListener('popstate', on);
    return () => window.removeEventListener('popstate', on);
  }, []);
  const go = (to: string) => {
    window.history.pushState(null, '', to);
    setPath(to);
  };
  return [path, go] as const;
}

function Soon({ page }: { page: Page }) {
  return (
    <section>
      <h2 className="text-base font-semibold">{page.label}</h2>
      <p className="mt-1 max-w-prose text-muted">{page.about}</p>
      <p className="mt-3 text-muted">Not built yet (build step {page.step}).</p>
    </section>
  );
}

function Overview({ user, go }: { user: User; go: (to: string) => void }) {
  const { days } = useUsageDays(1);
  return (
    <section>
      <StorageWarnings day={days[0]} />
      <h2 className="text-base font-semibold">Overview</h2>
      <p className="mt-1 text-muted">Signed in as {user.email} (staff).</p>
      <table className="mt-4 w-full max-w-3xl border-collapse">
        <thead>
          <tr className="border-b border-line text-left text-muted">
            <th className="py-1.5 pr-4 font-normal">Section</th>
            <th className="py-1.5 pr-4 font-normal">What it holds</th>
            <th className="py-1.5 font-normal">Step</th>
          </tr>
        </thead>
        <tbody>
          {PAGES.filter((p) => p.step).map((p) => (
            <tr key={p.path} className="border-b border-line align-top">
              <td className="py-1.5 pr-4 whitespace-nowrap">
                <button type="button" onClick={() => go(p.path)} className="text-accent hover:underline">
                  {p.label}
                </button>
              </td>
              <td className="py-1.5 pr-4">{p.about}</td>
              <td className="py-1.5 tabular-nums">{p.built ? 'Built' : p.step}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function Shell({ user }: { user: User }) {
  const [path, go] = usePath();
  // A page owns its path and everything under it, e.g. /tickets/abc.
  const page = PAGES.find((p) => p.path !== '/' && (path === p.path || path.startsWith(`${p.path}/`))) ?? PAGES[0];
  return (
    <div className="min-h-dvh">
      <header className="flex flex-wrap items-center gap-x-5 gap-y-1 border-b border-line bg-faint px-4 py-2">
        <Title />
        <nav className="flex flex-wrap gap-x-4" aria-label="Sections">
          {PAGES.map((p) => (
            <button
              key={p.path}
              type="button"
              aria-current={p === page ? 'page' : undefined}
              onClick={() => go(p.path)}
              className={p === page ? 'font-semibold underline' : 'text-accent hover:underline'}
            >
              {p.label}
            </button>
          ))}
        </nav>
        <span className="ml-auto text-muted">{user.email}</span>
        <button type="button" className="text-accent hover:underline" onClick={() => void signOut(auth)}>
          Sign out
        </button>
      </header>
      <main className="p-4">
        {page.path === '/tickets' ? (
          <TicketsPage path={path} go={go} />
        ) : page.path === '/devices' ? (
          <DevicesPage />
        ) : page.path === '/usage' ? (
          <UsagePage />
        ) : page.path === '/companies' ? (
          <CompaniesPage path={path} go={go} />
        ) : page.path === '/map' ? (
          <AppMapPage />
        ) : page.path === '/website' ? (
          <WebsitePage />
        ) : page.path === '/accounts' ? (
          <AccountsPage />
        ) : page.path === '/costs' ? (
          <CostsPage />
        ) : page.step ? (
          <Soon page={page} />
        ) : (
          <Overview user={user} go={go} />
        )}
      </main>
    </div>
  );
}

export function App() {
  const gate = useGate();
  if (gate.state === 'loading' || gate.state === 'checking') {
    return (
      <Centered>
        <Title />
        <p className="text-muted">Checking…</p>
      </Centered>
    );
  }
  if (gate.state === 'out') return <SignIn />;
  if (gate.state === 'denied') {
    return (
      <Centered>
        <Title />
        <p>
          <b>{gate.user.email ?? 'This account'}</b> isn’t on the staff list.
        </p>
        {!/staff list/i.test(gate.why) && <p className="text-sm text-muted">{gate.why}</p>}
        <button type="button" className={ghost} onClick={() => void signOut(auth)}>
          Sign out
        </button>
      </Centered>
    );
  }
  return <Shell user={gate.user} />;
}
