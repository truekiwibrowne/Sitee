import { useState } from 'react';
import { doc, updateDoc } from 'firebase/firestore';
import {
  canExport,
  CHARACTER_INFO,
  CHARACTERS,
  COSTUME_INFO,
  COSTUMES,
  FREE_CHARACTERS,
  paths,
  ROLE_LABEL,
  userSchema,
  type CharacterId,
  type CostumeId,
  type UserDoc,
} from '@site-streak/shared';
import { useAuth } from '../auth/AuthProvider';
import { DeleteAccount } from '../auth/DeleteAccount';
import { DateFormatSetting } from './DateFormat';
import { EmailRemindersSetting } from './EmailReminders';
import { useDocData } from '../data/useFirestore';
import { HistoryList } from '../history/History';
import { ExportCard } from '../export/ExportScreen';
import { db } from '../lib/firebase';
import { Avatar } from '../ui/Avatar';
import { Brix } from '../ui/Brix';
import { Button } from '../ui/Button';
import { MyTickets } from '../support/MyTickets';
import { useUnreadReply } from '../support/useMyTickets';
import { LegalLinks } from '../legal/LegalPage';
import { LockIcon } from '../ui/Icons';

/** Placeholder for tabs that later steps fill in. */
export function ComingSoon({ title, blurb }: { title: string; blurb: string }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 px-5 text-center">
      <Brix mood="sleeping" />
      <h1 className="text-2xl font-black">{title}</h1>
      <p className="text-muted">{blurb}</p>
    </div>
  );
}

/** Pick the character people see on leaderboards and your profile. Prize characters show locked until won. */
function AvatarPicker({ orgId, uid, me }: { orgId: string; uid: string; me: UserDoc }) {
  const owned = (id: CharacterId) => (FREE_CHARACTERS as readonly string[]).includes(id) || (me.unlockedCharacters as string[]).includes(id);
  return (
    <div role="radiogroup" aria-label="Your character" className="grid grid-cols-2 gap-2">
      {CHARACTERS.map((id) => {
        const on = id === me.avatar;
        const mine = owned(id);
        return (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={on}
            disabled={!mine}
            // Offline-safe: Firestore queues the change.
            onClick={() => void updateDoc(doc(db, paths.users(orgId), uid), { avatar: id }).catch(console.error)}
            className={`press flex flex-col items-center gap-1 rounded-card border-2 p-3 ${
              on ? 'border-ink bg-white shadow-chunky-ink' : mine ? 'border-card-line bg-white shadow-chunky-locked' : 'border-dashed border-card-line bg-cream'
            }`}
          >
            <span className={mine ? '' : 'opacity-40 grayscale'}>
              <Avatar id={id} size={64} costume={on ? me.costume : null} moving={on} />
            </span>
            <span className="font-black">{CHARACTER_INFO[id].name}</span>
            <span className="text-center text-xs text-muted">{mine ? CHARACTER_INFO[id].blurb : <><LockIcon /> Win it in a lunchbox</>}</span>
          </button>
        );
      })}
    </div>
  );
}

/** Costumes won in lunchboxes; tap one to wear it, tap again to take it off. */
function CostumePicker({ orgId, uid, me }: { orgId: string; uid: string; me: UserDoc }) {
  const wear = (costume: CostumeId | null) => void updateDoc(doc(db, paths.users(orgId), uid), { costume }).catch(console.error);
  return (
    <div className="grid grid-cols-3 gap-2">
      {COSTUMES.map((id) => {
        const mine = me.unlockedCostumes.includes(id);
        const on = me.costume === id;
        return (
          <button
            key={id}
            type="button"
            aria-pressed={on}
            disabled={!mine}
            onClick={() => wear(on ? null : id)}
            className={`press flex flex-col items-center gap-1 rounded-card border-2 p-2 ${
              on ? 'border-ink bg-white shadow-chunky-ink' : mine ? 'border-card-line bg-white shadow-chunky-locked' : 'border-dashed border-card-line bg-cream'
            }`}
          >
            <span className={mine ? '' : 'opacity-40 grayscale'}>
              <Avatar id={me.avatar} size={48} costume={id} />
            </span>
            <span className="text-center text-xs font-black">{mine ? COSTUME_INFO[id].name : <LockIcon label="Locked" />}</span>
          </button>
        );
      })}
    </div>
  );
}

/** Profile tab: who you are, your character, your past reports, demo notice and sign out. */
/** `onExport`: project and construction managers' way to Export reports. `onTour`: watch the first-time tour again. */
export function MeScreen({ onOpenSubmission, onExport, onTour }: { onOpenSubmission?: (submissionId: string) => void; onExport?: () => void; onTour?: () => void }) {
  const { user, claims, signOut } = useAuth();
  const { data: me } = useDocData(user && claims ? `${paths.users(claims.orgId)}/${user.uid}` : null, userSchema);
  // A reply from us puts Help at the top, and keeps it there while you're on Me.
  const unread = useUnreadReply(user?.uid ?? null);
  const [helpFirst, setHelpFirst] = useState(false);
  if (unread && !helpFirst) setHelpFirst(true);
  if (!user || !claims) return null;

  return (
    <div className="flex flex-col gap-5 px-5 pt-[20px] pb-6">
      <div className="flex items-center gap-3">
        {me && <Avatar id={me.avatar} size={64} costume={me.costume} moving />}
        <div>
          <h1 className="text-3xl font-black">{me?.name ?? user.displayName ?? (claims.demo ? 'Demo visitor' : 'Me')}</h1>
          <p className="font-bold text-muted">{ROLE_LABEL[claims.role]}</p>
        </div>
      </div>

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

      {me && (
        <section className="flex flex-col gap-2">
          <h2 className="text-lg font-black">Your character</h2>
          <AvatarPicker orgId={claims.orgId} uid={user.uid} me={me} />
          <h2 className="pt-2 text-lg font-black">Costumes</h2>
          <CostumePicker orgId={claims.orgId} uid={user.uid} me={me} />
        </section>
      )}

      {onOpenSubmission && (
        <section className="flex flex-col gap-2">
          <h2 className="text-lg font-black">My reports</h2>
          <HistoryList orgId={claims.orgId} uid={user.uid} onOpen={onOpenSubmission} />
        </section>
      )}

      {onExport && canExport(claims) && <ExportCard onOpen={onExport} />}

      {!helpFirst && <MyTickets uid={user.uid} />}

      {onTour && (
        <Button variant="ghost" caps={false} onClick={onTour}>
          Show me around again
        </Button>
      )}

      {me && !claims.demo && <EmailRemindersSetting orgId={claims.orgId} uid={user.uid} me={me} email={user.email} />}

      <DateFormatSetting orgId={claims.orgId} uid={user.uid} />

      {user.email && <p className="text-sm text-muted break-all">Signed in as {user.email}</p>}
      <Button variant="ghost" onClick={signOut}>
        Sign out
      </Button>
      <LegalLinks />
      <DeleteAccount />
    </div>
  );
}
