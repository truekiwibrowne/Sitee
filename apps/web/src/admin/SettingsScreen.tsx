import { useState } from 'react';
import { collection } from 'firebase/firestore';
import { orgSchema, paths, projectSchema, userSchema } from '@site-streak/shared';
import { db } from '../lib/firebase';
import { useAuth } from '../auth/AuthProvider';
import { DeleteAccount } from '../auth/DeleteAccount';
import { DateFormatSetting } from '../shell/DateFormat';
import { useDocData, useQueryData } from '../data/useFirestore';
import { LegalLinks } from '../legal/LegalPage';
import { MyTickets } from '../support/MyTickets';
import { useUnreadReply } from '../support/useMyTickets';
import { Button } from '../ui/Button';
import { ChartIcon, ChevronIcon } from '../ui/Icons';
import { Avatar } from '../ui/Avatar';
import { Clip } from '../ui/Clip';
import { CompanyName, OpenLeagueSwitch, Section, ShopPrices } from './CompanyScreen';
import { ProcoreConnection, useProcoreShown } from './Connections';
import { CompanyLogo } from '../export/CompanyLogo';
import { APP_URL } from './ShareInvite';

// The company admin's Settings tab (it replaces Me for admins: an admin has no path, so no
// character, costumes or lunchboxes). The company's settings in one place, in groups, then help
// and their own account.

export function SettingsScreen({ orgId }: { orgId: string }) {
  const { user, claims, signOut } = useAuth();
  const { data: org } = useDocData(paths.org(orgId), orgSchema);
  const { data: me } = useDocData(user ? `${paths.users(orgId)}/${user.uid}` : null, userSchema);
  const { data: projects } = useQueryData(collection(db, paths.projects(orgId)), `${orgId}/projects`, projectSchema);
  // A reply from us puts Help at the top, and keeps it there while you're here.
  const unread = useUnreadReply(user?.uid ?? null);
  const procoreShown = useProcoreShown(orgId);
  const [helpFirst, setHelpFirst] = useState(false);
  if (unread && !helpFirst) setHelpFirst(true);
  if (!user || !claims) return null;

  return (
    <div className="flex flex-col gap-6 px-5 pt-[20px] pb-8">
      <div className="flex items-center gap-3">
        {/* Admins with a work role keep their own character; admin-only accounts have Clip. */}
        {me && me.role !== 'admin' ? <Avatar id={me.avatar} size={64} costume={me.costume} moving /> : <Clip size={64} />}
        <div>
          <h1 className="text-3xl font-black">Settings</h1>
          <p className="font-bold text-muted">
            {me?.name ?? user.displayName ?? user.email ?? 'Admin'} · Admin{org ? ` of ${org.name}` : ''}
          </p>
        </div>
      </div>

      {!claims.demo && <OnAComputer />}

      {helpFirst && <MyTickets uid={user.uid} />}

      {claims.demo && (
        <div className="flex flex-col gap-2 rounded-card border-2 border-yellow bg-white p-4">
          <p>
            <strong className="font-black">Demo mode.</strong> Everything here is sample data and resets after a day.
          </p>
          <Button variant="ink" onClick={signOut}>
            Create a real account
          </Button>
        </div>
      )}

      <div className="grid items-start gap-6 md:grid-cols-2 2xl:grid-cols-3">
        <Section title="Company">
          <CompanyName orgId={orgId} />
        </Section>

        <Section title="Logo on PDFs">
          <CompanyLogo orgId={orgId} />
        </Section>

        <Section title="Leaderboards">
          <OpenLeagueSwitch orgId={orgId} />
        </Section>

        <Section title="XP shop prices">
          <ShopPrices orgId={orgId} />
        </Section>

        {procoreShown && (
          <Section title="Connections">
            <ProcoreConnection orgId={orgId} projects={projects} />
          </Section>
        )}

        <Section title="Dashboard and office TVs">
          <a
            href="/dashboard"
            target="_blank"
            rel="noopener"
            className="press flex items-center gap-3 rounded-card border-2 border-card-line bg-white p-4 shadow-chunky-locked"
          >
            <span className="grid size-11 shrink-0 place-items-center rounded-btn bg-yellow shadow-chunky-yellow">
              <ChartIcon size={28} />
            </span>
            <span className="flex-1">
              <span className="block font-black">Open the company dashboard</span>
              <span className="block text-sm text-muted">Pick what it shows, add your own charts, and pair office TVs there.</span>
            </span>
            <ChevronIcon className="text-muted" />
          </a>
        </Section>

        {!helpFirst && <MyTickets uid={user.uid} />}

        <Section title="Your account">
          <DateFormatSetting orgId={orgId} uid={user.uid} />
          {user.email && <p className="text-sm break-all text-muted">Signed in as {user.email}</p>}
          <Button variant="ghost" onClick={signOut}>
            Sign out
          </Button>
          <LegalLinks />
          <DeleteAccount />
        </Section>
      </div>
    </div>
  );
}

/**
 * Under the admin's name on a phone or tablet: setting up and running the company is easier on a
 * computer, where the same account opens the same company with a menu down the side and wider
 * pages. Hidden once the screen is computer-wide.
 */
function OnAComputer() {
  const [copied, setCopied] = useState(false);
  const host = APP_URL.replace(/^https?:\/\//, '');
  return (
    <div className="flex flex-col gap-3 rounded-card border-2 border-card-line bg-white p-4 lg:hidden">
      <div className="flex items-start gap-3">
        <span className="grid size-11 shrink-0 place-items-center rounded-btn bg-yellow shadow-chunky-yellow">
          <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <rect x="4" y="5" width="16" height="11" rx="1.5" />
            <path d="M2 19h20" />
          </svg>
        </span>
        <div className="flex-1">
          <p className="font-black">Easier on a computer</p>
          <p className="text-sm text-muted">
            Setting up your company, building tasks, assigning work and managing people are all quicker on a bigger screen. On your laptop or desktop, open{' '}
            <strong className="font-black break-all text-ink">{host}</strong> in a web browser and sign in with this same account. It’s the same company, so everything you do there
            shows up here too.
          </p>
        </div>
      </div>
      <Button
        variant="ghost"
        caps={false}
        onClick={() => {
          void navigator.clipboard
            ?.writeText(APP_URL)
            .then(() => setCopied(true))
            .catch(() => undefined);
        }}
      >
        {copied ? 'Link copied' : 'Copy the link'}
      </Button>
    </div>
  );
}
