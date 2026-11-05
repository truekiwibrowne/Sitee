import { useState } from 'react';
import { collection, query, where } from 'firebase/firestore';
import { paths, SEVERITY_LABEL, supportTicketSchema } from '@site-streak/shared';
import { db } from '../lib/firebase';
import { useQueryData } from '../data/useFirestore';
import { Button } from '../ui/Button';
import { ReportProblem } from './ReportProblem';

const STATUS_TEXT = { new: 'Sent', seen: 'We’re looking at it', fixed: 'Fixed' } as const;

/** On Me: report a problem, and how the ones you've sent are going. */
export function MyTickets({ uid }: { uid: string }) {
  const { data } = useQueryData(query(collection(db, paths.supportTickets), where('uid', '==', uid)), `support/${uid}`, supportTicketSchema);
  const [open, setOpen] = useState(false);
  const tickets = [...data].sort((a, b) => b.createdAt.toMillis() - a.createdAt.toMillis()).slice(0, 5);
  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-lg font-black">Help</h2>
      <Button variant="ghost" caps={false} onClick={() => setOpen(true)}>
        Report a problem
      </Button>
      {tickets.length > 0 && (
        <ul className="flex flex-col gap-1.5">
          {tickets.map((t) => (
            <li key={t.id} className="rounded-btn border-2 border-card-line bg-white px-3 py-2 text-sm">
              <span className="line-clamp-2 font-bold">{t.message}</span>
              <span className="text-muted">
                {new Date(t.createdAt.toMillis()).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })} · {SEVERITY_LABEL[t.severity]} ·{' '}
                <b className={t.status === 'fixed' ? 'text-teal-shadow' : ''}>{STATUS_TEXT[t.status]}</b>
              </span>
            </li>
          ))}
        </ul>
      )}
      {open && <ReportProblem onClose={() => setOpen(false)} />}
    </section>
  );
}
