import { doc, updateDoc } from 'firebase/firestore';
import { paths, remindersOf, type EmailReminders, type UserDoc } from '@site-streak/shared';
import { db } from '../lib/firebase';
import { Check } from '../ui/Field';

// On Me: which email reminders this person gets (packages/shared/src/reminders.ts). Sent by the
// hourly job in their first project's time; all on until they turn one off.

const CHOICES: { key: keyof EmailReminders; label: string; hint: string }[] = [
  { key: 'morning', label: 'Today’s tasks', hint: 'At 6 am, with anything new from your manager.' },
  { key: 'streak', label: 'Streak about to end', hint: 'Two hours before knock-off, if tasks are left.' },
  { key: 'newToday', label: 'New tasks for today', hint: 'When one is added later in the day.' },
];

export function EmailRemindersSetting({ orgId, uid, me, email }: { orgId: string; uid: string; me: UserDoc; email: string | null }) {
  const current = remindersOf(me);
  const set = (key: keyof EmailReminders, on: boolean) => {
    void updateDoc(doc(db, paths.users(orgId), uid), { emailReminders: { ...current, [key]: on } }).catch(console.error);
  };
  return (
    <section className="flex flex-col gap-1">
      <h2 className="text-lg font-black">Email reminders</h2>
      <p className="text-sm text-muted break-all">{email ? `Sent to ${email}.` : 'Sent to your sign-in email.'}</p>
      {CHOICES.map((c) => (
        <Check key={c.key} checked={current[c.key]} onChange={(on) => set(c.key, on)}>
          <span className="flex flex-col">
            <span>{c.label}</span>
            <span className="text-sm font-semibold text-muted">{c.hint}</span>
          </span>
        </Check>
      ))}
    </section>
  );
}
