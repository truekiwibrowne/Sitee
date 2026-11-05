import { useEffect, useState } from 'react';
import { BottomNav, type NavTab } from '../shell/BottomNav';
import { MeScreen } from '../shell/SimpleScreens';
import { AssignScreen } from '../foreman/AssignScreen';
import { CompanyScreen } from './CompanyScreen';
import { FormsScreen } from './FormsScreen';
import { PeopleScreen } from './PeopleScreen';

type AdminTab = 'company' | 'forms' | 'assign' | 'people' | 'me';

const ADMIN_TABS: NavTab<AdminTab>[] = [
  { id: 'company', label: 'Company', icon: 'M4 21V7l8-4 8 4v14M9 21v-6h6v6M8 10h.01M12 10h.01M16 10h.01' },
  { id: 'forms', label: 'Tasks', icon: 'M7 3h10a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM9 8h6M9 12h6M9 16h3' },
  { id: 'assign', label: 'Assign', icon: 'M9 5h6M9 3h6v4H9zM6 5H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-1M8 13l3 3 5-6' },
  { id: 'people', label: 'People', icon: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21a7 7 0 0 1 14 0M17 11a3 3 0 1 0 0-6M22 20a6 6 0 0 0-4-5.6' },
  { id: 'me', label: 'Me', icon: 'M12 4a4 4 0 1 1 0 8 4 4 0 0 1 0-8zM4 21a8 8 0 0 1 16 0' },
];

/** The company admin's app: projects and zones, tasks (forms and lessons), assigning tasks to anyone, and people. */
export function AdminApp({ orgId, uid }: { orgId: string; uid: string }) {
  const [tab, setTab] = useState<AdminTab>('company');
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [tab]);

  return (
    <div className="mx-auto flex min-h-dvh max-w-[430px] flex-col">
      <main className="flex flex-1 flex-col pt-[env(safe-area-inset-top)]">
        {tab === 'company' && <CompanyScreen orgId={orgId} />}
        {tab === 'forms' && <FormsScreen orgId={orgId} />}
        {tab === 'assign' && <AssignScreen orgId={orgId} uid={uid} />}
        {tab === 'people' && <PeopleScreen orgId={orgId} uid={uid} />}
        {tab === 'me' && <MeScreen />}
      </main>
      <BottomNav tabs={ADMIN_TABS} active={tab} onChange={setTab} />
    </div>
  );
}
