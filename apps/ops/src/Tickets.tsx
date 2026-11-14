import { useEffect, useState, type ReactNode } from 'react';
import { collection, limit, onSnapshot, orderBy, query, where } from 'firebase/firestore';
import { getDownloadURL, ref } from 'firebase/storage';
import { httpsCallable } from 'firebase/functions';
import {
  mailLogSchema,
  paths,
  ROLE_LABEL,
  STATUS_LABEL,
  SUPPORT_REPLY_MAX,
  SUPPORT_SEVERITIES,
  SUPPORT_STATUSES,
  supportTicketSchema,
  type MailLog,
  type StaffTicketInput,
  type SupportSeverity,
  type SupportStatus,
  type SupportTicket,
} from '@site-streak/shared';
import { db, functions, storage } from './firebase';
import { field, ghost, link, primary, when } from './ui';

// Support tickets (docs/BACK_OF_HOUSE.md, part 1). Staff read every ticket (firestore.rules);
// every change goes through the staffTicket Cloud Function.

type Ticket = SupportTicket & { id: string };

/** Tickets loaded, newest first. Enough for now; older ones can be paged in later. */
const LOAD = 500;

const SEVERITY_SHORT: Record<SupportSeverity, string> = { blocking: 'Can’t work', annoying: 'Annoying', idea: 'Idea' };

function useTickets() {
  const [state, setState] = useState<{ tickets: Ticket[]; loading: boolean; error: string | null }>({ tickets: [], loading: true, error: null });
  useEffect(
    () =>
      onSnapshot(
        query(collection(db, paths.supportTickets), orderBy('createdAt', 'desc'), limit(LOAD)),
        (snap) =>
          setState({
            tickets: snap.docs.flatMap((d) => {
              const parsed = supportTicketSchema.safeParse(d.data());
              if (!parsed.success) console.warn(`Skipping malformed ticket ${d.id}`, parsed.error);
              return parsed.success ? [{ ...parsed.data, id: d.id }] : [];
            }),
            loading: false,
            error: null,
          }),
        (err) => setState({ tickets: [], loading: false, error: err.message }),
      ),
    [],
  );
  return state;
}

/** Each main ticket with the tickets linked to it ("the same problem"). */
function groupsOf(tickets: Ticket[]) {
  const ids = new Set(tickets.map((t) => t.id));
  const linked = new Map<string, Ticket[]>();
  for (const t of tickets) if (t.linkedTo && ids.has(t.linkedTo)) linked.set(t.linkedTo, [...(linked.get(t.linkedTo) ?? []), t]);
  return tickets.filter((t) => !t.linkedTo || !ids.has(t.linkedTo)).map((main) => ({ main, linked: linked.get(main.id) ?? [] }));
}
type Group = ReturnType<typeof groupsOf>[number];

const companyKey = (t: Ticket) => t.orgId ?? '';
const companyName = (t: Ticket) => t.orgName ?? t.orgId ?? 'No company';
const who = (t: Ticket) => `${t.name || 'No name'}${t.role ? ` (${ROLE_LABEL[t.role]})` : ''}`;

/** Calls staffTicket, with busy and error state. */
function useStaffTicket() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (input: StaffTicketInput) => {
    setBusy(true);
    setError(null);
    try {
      await httpsCallable(functions, 'staffTicket')(input);
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'That didn’t work.');
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { run, busy, error };
}

type Filters = { status: 'open' | 'all' | SupportStatus; severity: 'all' | SupportSeverity; company: string };
const ALL_COMPANIES = '*';

export function TicketsPage({ path, go }: { path: string; go: (to: string) => void }) {
  const { tickets, loading, error } = useTickets();
  // Kept here, so they're still set on coming back from a ticket.
  const [filters, setFilters] = useState<Filters>({ status: 'open', severity: 'all', company: ALL_COMPANIES });
  const openId = path.startsWith('/tickets/') ? decodeURIComponent(path.slice('/tickets/'.length)) : null;

  if (error) return <p className="text-bad">Couldn’t load tickets: {error}</p>;
  if (loading) return <p className="text-muted">Loading…</p>;
  if (openId) {
    const ticket = tickets.find((t) => t.id === openId);
    if (!ticket) {
      return (
        <p>
          No ticket {openId}.{' '}
          <button type="button" className={link} onClick={() => go('/tickets')}>
            All tickets
          </button>
        </p>
      );
    }
    return <TicketDetail ticket={ticket} tickets={tickets} go={go} />;
  }
  return <TicketList tickets={tickets} filters={filters} setFilters={setFilters} go={go} />;
}

function TicketList({ tickets, filters, setFilters, go }: { tickets: Ticket[]; filters: Filters; setFilters: (f: Filters) => void; go: (to: string) => void }) {
  const [picked, setPicked] = useState<string[]>([]);
  const { run, busy, error } = useStaffTicket();
  const companies = [...new Map(tickets.map((t) => [companyKey(t), companyName(t)])).entries()].sort((a, b) => a[1].localeCompare(b[1]));

  const matches = ({ main, linked }: Group) =>
    (filters.status === 'all' || (filters.status === 'open' ? main.status === 'new' || main.status === 'seen' : main.status === filters.status)) &&
    (filters.severity === 'all' || main.severity === filters.severity) &&
    (filters.company === ALL_COMPANIES || [main, ...linked].some((t) => companyKey(t) === filters.company));
  const shown = groupsOf(tickets).filter(matches);

  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  async function linkPicked() {
    if (await run({ action: 'link', ids: picked })) setPicked([]);
  }

  return (
    <section>
      <h2 className="text-base font-semibold">Support tickets</h2>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-1.5">
          Status
          <select className={field} value={filters.status} onChange={(e) => setFilters({ ...filters, status: e.target.value as Filters['status'] })}>
            <option value="open">Open (new or looking into it)</option>
            <option value="all">All</option>
            {SUPPORT_STATUSES.map((s) => (
              <option key={s} value={s}>
                {STATUS_LABEL[s]}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-1.5">
          How bad
          <select className={field} value={filters.severity} onChange={(e) => setFilters({ ...filters, severity: e.target.value as Filters['severity'] })}>
            <option value="all">All</option>
            {SUPPORT_SEVERITIES.map((s) => (
              <option key={s} value={s}>
                {SEVERITY_SHORT[s]}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-1.5">
          Company
          <select className={field} value={filters.company} onChange={(e) => setFilters({ ...filters, company: e.target.value })}>
            <option value={ALL_COMPANIES}>All</option>
            {companies.map(([key, name]) => (
              <option key={key} value={key}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <span className="text-muted">
          {shown.length} {shown.length === 1 ? 'problem' : 'problems'}, {shown.reduce((n, g) => n + 1 + g.linked.length, 0)} tickets
        </span>
        <span className="flex-1" />
        <button type="button" className={ghost} disabled={picked.length < 2 || busy} onClick={() => void linkPicked()}>
          {busy ? 'Linking…' : picked.length >= 2 ? `Link ${picked.length} as the same problem` : 'Link as the same problem'}
        </button>
      </div>
      {error && <p className="mt-2 text-bad">{error}</p>}

      {shown.length === 0 ? (
        <p className="mt-4 text-muted">No tickets match.</p>
      ) : (
        <table className="mt-3 w-full border-collapse">
          <thead>
            <tr className="border-b border-line text-left text-muted">
              <th className="w-6 py-1.5 font-normal">
                <span className="sr-only">Pick</span>
              </th>
              <th className="py-1.5 pr-3 font-normal">Sent</th>
              <th className="py-1.5 pr-3 font-normal">How bad</th>
              <th className="py-1.5 pr-3 font-normal">Status</th>
              <th className="py-1.5 pr-3 font-normal">Company</th>
              <th className="py-1.5 pr-3 font-normal">From</th>
              <th className="py-1.5 pr-3 font-normal">Message</th>
              <th className="py-1.5 pr-3 text-right font-normal" title="Tickets about the same problem">
                Hit
              </th>
              <th className="py-1.5 text-right font-normal">Replies</th>
            </tr>
          </thead>
          <tbody>
            {shown.map(({ main, linked }) => (
              <tr key={main.id} className="border-b border-line align-top hover:bg-faint">
                <td className="py-1.5">
                  <input type="checkbox" aria-label={`Pick the ticket from ${main.name}`} checked={picked.includes(main.id)} onChange={() => toggle(main.id)} />
                </td>
                <td className="py-1.5 pr-3 whitespace-nowrap tabular-nums">{when(main.createdAt.toMillis())}</td>
                <td className={`py-1.5 pr-3 whitespace-nowrap ${main.severity === 'blocking' ? 'font-semibold text-bad' : ''}`}>{SEVERITY_SHORT[main.severity]}</td>
                <td className={`py-1.5 pr-3 whitespace-nowrap ${main.status === 'new' ? 'font-semibold' : ''}`}>{STATUS_LABEL[main.status]}</td>
                <td className="py-1.5 pr-3">{companyName(main)}</td>
                <td className="py-1.5 pr-3">{who(main)}</td>
                <td className="py-1.5 pr-3">
                  <button type="button" className={`${link} line-clamp-2 text-left`} onClick={() => go(`/tickets/${main.id}`)}>
                    {main.message}
                  </button>
                </td>
                <td className="py-1.5 pr-3 text-right tabular-nums">{1 + linked.length}</td>
                <td className="py-1.5 text-right tabular-nums">{main.replies.length || ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p className="mt-3 text-muted">Tick two or more to link them as the same problem. Linked tickets show under the oldest one.</p>
    </section>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <tr className="border-b border-line align-top">
      <th className="w-40 py-1 pr-4 text-left font-normal text-muted">{label}</th>
      <td className="py-1 break-words">{children}</td>
    </tr>
  );
}

function Screenshot({ path }: { path: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    getDownloadURL(ref(storage, path)).then(
      (u) => live && setUrl(u),
      () => live && setFailed(true),
    );
    return () => {
      live = false;
    };
  }, [path]);
  if (failed) return <span className="text-bad">Couldn’t load it ({path}).</span>;
  if (!url) return <span className="text-muted">Loading…</span>;
  return (
    <a href={url} target="_blank" rel="noopener noreferrer">
      <img src={url} alt="Screenshot sent with the ticket" className="max-h-96 max-w-md border border-line" />
    </a>
  );
}

/** Emails tried for one ticket's replies (ops/mail/log), oldest first. */
function useMailLog(ticketId: string) {
  const [log, setLog] = useState<(MailLog & { id: string })[]>([]);
  useEffect(
    () =>
      onSnapshot(
        query(collection(db, paths.mailLog), where('ticketId', '==', ticketId)),
        (snap) =>
          setLog(
            snap.docs
              .flatMap((d) => {
                const parsed = mailLogSchema.safeParse(d.data());
                return parsed.success ? [{ ...parsed.data, id: d.id }] : [];
              })
              .sort((a, b) => a.at.toMillis() - b.at.toMillis()),
          ),
        () => setLog([]),
      ),
    [ticketId],
  );
  return log;
}

const MAIL_STATUS = { sent: 'Emailed', failed: 'Email failed', skipped: 'Not emailed' } as const;

function TicketDetail({ ticket, tickets, go }: { ticket: Ticket; tickets: Ticket[]; go: (to: string) => void }) {
  const { run, busy, error } = useStaffTicket();
  const mailLog = useMailLog(ticket.id);
  const mainId = ticket.linkedTo ?? ticket.id;
  const group = tickets.filter((t) => t.id === mainId || t.linkedTo === mainId);
  const others = group.filter((t) => t.id !== ticket.id);
  const isMain = !ticket.linkedTo;
  const [reply, setReply] = useState('');
  const [toAll, setToAll] = useState(true);
  const c = ticket.context;

  async function send() {
    if (await run({ action: 'reply', id: ticket.id, text: reply, toAll: toAll && others.length > 0 })) setReply('');
  }

  return (
    <section className="max-w-4xl">
      <button type="button" className={link} onClick={() => go('/tickets')}>
        ← All tickets
      </button>
      <h2 className="mt-2 text-base font-semibold">
        {SEVERITY_SHORT[ticket.severity]} · {who(ticket)} · {companyName(ticket)}
      </h2>
      <p className="mt-2 border border-line bg-faint p-3 whitespace-pre-wrap">{ticket.message}</p>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-1.5">
          Status
          <select className={field} value={ticket.status} disabled={busy} onChange={(e) => void run({ action: 'status', id: ticket.id, status: e.target.value as SupportStatus })}>
            {SUPPORT_STATUSES.map((s) => (
              <option key={s} value={s}>
                {STATUS_LABEL[s]}
              </option>
            ))}
          </select>
        </label>
        {isMain && others.length > 0 && <span className="text-muted">Changes all {group.length} in this problem.</span>}
      </div>
      {error && <p className="mt-2 text-bad">{error}</p>}

      <table className="mt-4 w-full border-collapse">
        <tbody>
          <Row label="Sent">{when(ticket.createdAt.toMillis())}</Row>
          <Row label="From">
            {who(ticket)}, {ticket.email || 'no email'}
          </Row>
          <Row label="Company">
            {companyName(ticket)}
            {ticket.orgId && ticket.orgName && <span className="text-muted"> ({ticket.orgId})</span>}
          </Row>
          <Row label="Screen">{c.screen}</Row>
          <Row label="App version">{c.appVersion}</Row>
          <Row label="Device">
            {c.platform}, {c.viewport}, {c.online ? 'online' : 'offline when sent'}
          </Row>
          <Row label="Browser">
            <span className="font-mono text-xs">{c.userAgent}</span>
          </Row>
          <Row label="Language, time zone">
            {c.language}, {c.timezone}
          </Row>
          <Row label="Recent errors">
            {c.recentErrors.length === 0 ? (
              <span className="text-muted">None</span>
            ) : (
              <pre className="font-mono text-xs whitespace-pre-wrap">{c.recentErrors.join('\n\n')}</pre>
            )}
          </Row>
          <Row label="Screenshot">{ticket.screenshotPath ? <Screenshot path={ticket.screenshotPath} /> : <span className="text-muted">None</span>}</Row>
          <Row label="Ticket id">
            <span className="font-mono text-xs">{ticket.id}</span>
          </Row>
        </tbody>
      </table>

      <h3 className="mt-6 font-semibold">Same problem ({group.length})</h3>
      {others.length === 0 ? (
        <p className="mt-1 text-muted">Only this one. Tick tickets in the list to link them.</p>
      ) : (
        <>
          <ul className="mt-1">
            {others.map((t) => (
              <li key={t.id} className="border-b border-line py-1">
                <button type="button" className={link} onClick={() => go(`/tickets/${t.id}`)}>
                  {when(t.createdAt.toMillis())} · {who(t)} · {companyName(t)}
                </button>
                {t.id === mainId && <span className="text-muted"> (main ticket)</span>}
                <span className="block truncate text-muted">{t.message}</span>
              </li>
            ))}
          </ul>
          <button type="button" className={`${ghost} mt-2`} disabled={busy} onClick={() => void run({ action: 'unlink', id: ticket.id })}>
            Take this one out of the group
          </button>
        </>
      )}

      <h3 className="mt-6 font-semibold">Replies ({ticket.replies.length})</h3>
      {ticket.replies.length > 0 && (
        <ul className="mt-1">
          {ticket.replies.map((r, i) => (
            <li key={i} className="border-b border-line py-1.5">
              <span className="text-muted">{when(r.at.toMillis())}</span>
              <p className="whitespace-pre-wrap">{r.text}</p>
            </li>
          ))}
        </ul>
      )}
      {mailLog.length > 0 && (
        <ul className="mt-1 text-muted">
          {mailLog.map((m) => (
            <li key={m.id} className={m.status === 'failed' ? 'text-bad' : ''}>
              {when(m.at.toMillis())} · {m.kind === 'newTicket' ? 'Support inbox: ' : ''}{MAIL_STATUS[m.status]}
              {m.to && ` to ${m.to}`}
              {m.status !== 'sent' && m.detail && `: ${m.detail}`}
            </li>
          ))}
        </ul>
      )}
      {ticket.unread && <p className="mt-1 text-muted">Not seen in the app yet by {ticket.name || 'them'}.</p>}
      <div className="mt-2 flex flex-col gap-2">
        <textarea
          rows={4}
          maxLength={SUPPORT_REPLY_MAX}
          className="border border-line p-1.5"
          value={reply}
          onChange={(e) => setReply(e.target.value)}
          aria-label="Reply"
          placeholder="Write a reply. They’ll see it in the app, on Me → Help, and by email."
        />
        {others.length > 0 && (
          <label className="flex items-center gap-1.5">
            <input type="checkbox" checked={toAll} onChange={(e) => setToAll(e.target.checked)} />
            Send to all {group.length} people with this problem
          </label>
        )}
        <div className="flex items-center gap-3">
          <button type="button" className={primary} disabled={busy || !reply.trim()} onClick={() => void send()}>
            {busy ? 'Sending…' : 'Send reply'}
          </button>
          <span className="text-muted">They’ll see it in the app and {ticket.email ? `by email at ${ticket.email}` : 'not by email (no address on this ticket)'}.</span>
        </div>
      </div>
    </section>
  );
}
