import { useEffect, useState } from 'react';
import { doc, updateDoc } from 'firebase/firestore';
import { paths, SEVERITY_LABEL, STATUS_FOR_SENDER } from '@site-streak/shared';
import { db } from '../lib/firebase';
import { Button } from '../ui/Button';
import { ReportProblem } from './ReportProblem';
import { useMyTickets } from './useMyTickets';
import { locale } from '../lib/dates';

const day = (ms: number) => new Date(ms).toLocaleDateString(locale(), { day: 'numeric', month: 'short' });

/** On Me: report a problem, how the ones you've sent are going, and our replies. */
export function MyTickets({ uid }: { uid: string }) {
  const all = useMyTickets(uid);
  const [open, setOpen] = useState(false);
  // Tickets that had a new reply when you opened this, so they stay marked while you read.
  const [fresh, setFresh] = useState<string[]>([]);
  const unread = all.filter((t) => t.unread && !fresh.includes(t.id)).map((t) => t.id);
  if (unread.length) setFresh([...fresh, ...unread]);

  // Seen: clears the dot on the Me tab.
  const unreadKey = all.filter((t) => t.unread).map((t) => t.id).join(',');
  useEffect(() => {
    for (const id of unreadKey ? unreadKey.split(',') : []) void updateDoc(doc(db, paths.supportTickets, id), { unread: false }).catch(() => undefined);
  }, [unreadKey]);

  const tickets = all.filter((t, i) => i < 5 || fresh.includes(t.id));
  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-lg font-black">Help</h2>
      <Button variant="ghost" caps={false} onClick={() => setOpen(true)}>
        Report a problem
      </Button>
      {tickets.length > 0 && (
        <ul className="flex flex-col gap-1.5">
          {tickets.map((t) => {
            const isNew = fresh.includes(t.id);
            return (
              <li key={t.id} className={`flex flex-col gap-1 rounded-btn border-2 bg-white px-3 py-2 text-sm ${isNew ? 'border-teal' : 'border-card-line'}`}>
                <span className="line-clamp-2 font-bold">{t.message}</span>
                <span className="text-muted">
                  {day(t.createdAt.toMillis())} · {SEVERITY_LABEL[t.severity]} ·{' '}
                  <b className={t.status === 'fixed' ? 'text-teal-shadow' : ''}>{STATUS_FOR_SENDER[t.status]}</b>
                </span>
                {t.replies.map((r, i) => (
                  <div key={i} className="mt-1 border-l-4 border-teal pl-2">
                    <span className="block text-xs font-bold text-muted">
                      Site Streak team · {day(r.at.toMillis())}
                      {isNew && i === t.replies.length - 1 && <b className="ml-1.5 text-teal-shadow">New</b>}
                    </span>
                    <p className="whitespace-pre-wrap">{r.text}</p>
                  </div>
                ))}
              </li>
            );
          })}
        </ul>
      )}
      {open && <ReportProblem onClose={() => setOpen(false)} />}
    </section>
  );
}
