import { useEffect, useState, type ReactNode } from 'react';
import { orgSchema, paths } from '@site-streak/shared';
import { useDocData } from '../data/useFirestore';
import { BottomNav, NewDot, NewDotLabel, type NavTab } from '../shell/BottomNav';
import { useUnreadReply } from '../support/useMyTickets';
import { AssignScreen } from '../foreman/AssignScreen';
import { ChartIcon } from '../ui/Icons';
import { CompanyScreen } from './CompanyScreen';
import { FormsScreen } from './FormsScreen';
import { PeopleScreen } from './PeopleScreen';
import { SettingsScreen } from './SettingsScreen';
import { markFormsSeen } from './SetupChecklist';
import { SupportButton } from '../support/SupportButton';

type AdminTab = 'company' | 'forms' | 'assign' | 'people' | 'settings';

const ADMIN_TABS: NavTab<AdminTab>[] = [
  { id: 'company', label: 'Company', icon: 'M4 21V7l8-4 8 4v14M9 21v-6h6v6M8 10h.01M12 10h.01M16 10h.01' },
  { id: 'forms', label: 'Tasks', icon: 'M7 3h10a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM9 8h6M9 12h6M9 16h3' },
  { id: 'assign', label: 'Assign', icon: 'M9 5h6M9 3h6v4H9zM6 5H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-1M8 13l3 3 5-6' },
  { id: 'people', label: 'People', icon: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21a7 7 0 0 1 14 0M17 11a3 3 0 1 0 0-6M22 20a6 6 0 0 0-4-5.6' },
  {
    id: 'settings',
    label: 'Settings',
    icon: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z',
  },
];

const SOLO_TABS: AdminTab[] = ['company', 'forms', 'settings'];

/** The menu down the left on a computer, in place of the tab bar. */
function SideNav({ orgId, tabs, active, onChange, modeSwitch }: { orgId: string; tabs: NavTab<AdminTab>[]; active: AdminTab; onChange: (tab: AdminTab) => void; modeSwitch?: ReactNode }) {
  const { data: org } = useDocData(paths.org(orgId), orgSchema);
  return (
    <nav className="sticky top-0 hidden h-dvh flex-col gap-1 border-r-2 border-card-line bg-white px-4 py-6 lg:flex" aria-label="Admin">
      <div className="mb-6 flex items-center gap-3 px-2">
        <span className="grid size-11 shrink-0 place-items-center rounded-btn bg-yellow text-xl font-black shadow-chunky-yellow">{org?.name.charAt(0).toUpperCase()}</span>
        <span className="min-w-0">
          <span className="block truncate font-black">{org?.name}</span>
          <span className="block text-sm font-bold text-muted">{org?.solo ? 'Settings' : 'Admin'}</span>
        </span>
      </div>
      {modeSwitch && <div className="mb-4">{modeSwitch}</div>}
      {tabs.map((t) => {
        const on = t.id === active;
        return (
          <button
            key={t.id}
            type="button"
            onClick={() => onChange(t.id)}
            aria-current={on ? 'page' : undefined}
            className={`flex min-h-12 items-center gap-3 rounded-btn px-3 text-left ${on ? 'bg-ink font-black text-white' : 'font-bold text-muted hover:bg-cream'}`}
          >
            <span className="relative">
              <svg width="22" height="22" viewBox="0 0 24 24" fill={on ? '#FFC93C' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d={t.icon} />
              </svg>
              {t.dot && <NewDot className="-top-0.5 -right-1" />}
            </span>
            {t.label}
            {t.dot && <NewDotLabel />}
          </button>
        );
      })}
      <span className="flex-1" />
      {!org?.solo && (
        <a href="/dashboard" target="_blank" rel="noopener" className="flex min-h-12 items-center gap-3 rounded-btn border-2 border-card-line px-3 font-black hover:bg-cream">
          <ChartIcon size={22} />
          Company dashboard
        </a>
      )}
    </nav>
  );
}

/**
 * The company admin's app: projects and zones, tasks (forms and lessons), assigning tasks to
 * anyone, and people. Admins mostly work on a computer, so on a wide screen it has a menu
 * down the left and wider pages; on a phone, the same screens with the tab bar. A tablet keeps
 * the tab bar but gets the full width (the screens lay out in columns from `md:` up).
 */
/** `modeSwitch`: for an admin who also has a work role, the switch back to their own path. */
export function AdminApp({ orgId, uid, modeSwitch }: { orgId: string; uid: string; modeSwitch?: ReactNode }) {
  const [tab, setTab] = useState<AdminTab>('company');
  const unread = useUnreadReply(uid);
  const { data: org } = useDocData(paths.org(orgId), orgSchema);
  // A company of one (docs/SOLO_PLAY.md) only needs its site, its forms and settings: nobody to
  // invite or assign to yet.
  const shown = org?.solo ? ADMIN_TABS.filter((t) => SOLO_TABS.includes(t.id)).map((t) => (t.id === 'company' ? { ...t, label: 'My site' } : t)) : ADMIN_TABS;
  const tabs = shown.map((t) => (t.id === 'settings' ? { ...t, dot: unread } : t));
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [tab]);
  // Opening Forms ticks "Check your forms" on the Get set up list.
  const formsSeen = !org || org.demo || org.setup.forms === true;
  useEffect(() => {
    if (tab === 'forms' && !formsSeen) markFormsSeen(orgId);
  }, [tab, formsSeen, orgId]);

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[260px_1fr]">
      <SideNav orgId={orgId} tabs={tabs} active={tab} onChange={setTab} modeSwitch={modeSwitch} />
      <div className="mx-auto flex min-h-dvh w-full max-w-[430px] flex-col md:max-w-none lg:max-w-[1600px] lg:px-6 lg:py-4">
        {modeSwitch && <div className="px-5 pt-[max(12px,env(safe-area-inset-top))] lg:hidden">{modeSwitch}</div>}
        {/* The frame leaves room for the phone's cutout (or the switch does); tab screens don't again. */}
        <main className={`flex flex-1 flex-col ${modeSwitch ? '' : 'pt-[env(safe-area-inset-top)]'}`}>
          {tab === 'company' && <CompanyScreen orgId={orgId} onGo={(step) => setTab(step === 'project' ? 'company' : step)} />}
          {tab === 'forms' && <FormsScreen orgId={orgId} />}
          {tab === 'assign' && <AssignScreen orgId={orgId} uid={uid} asAdmin />}
          {tab === 'people' && <PeopleScreen orgId={orgId} uid={uid} />}
          {tab === 'settings' && <SettingsScreen orgId={orgId} />}
        </main>
        <SupportButton sideNav />
        <div className="sticky bottom-0 z-10 lg:hidden">
          <BottomNav tabs={tabs} active={tab} onChange={setTab} />
        </div>
      </div>
    </div>
  );
}
