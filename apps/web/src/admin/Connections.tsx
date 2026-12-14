import { useEffect, useState } from 'react';
import { collection, doc, limit, orderBy, query, updateDoc } from 'firebase/firestore';
import { outboxSchema, paths, procoreChoicesSchema, procoreConnectionSchema, type ProcoreSend, type Project, type TemplateBody } from '@site-streak/shared';
import { db } from '../lib/firebase';
import { useDocData, useQueryData } from '../data/useFirestore';
import { useNow } from '../data/useNow';
import { Button } from '../ui/Button';
import { Check, ErrorNote, Select } from '../ui/Field';
import { chooseProcoreCompany, disconnectProcore, importFromProcore, messageOf, procoreProjects, refreshFromProcore, retrySend, startProcoreLink } from './api';
import { CheckIcon } from '../ui/Icons';
import { locale } from '../lib/dates';

// Admin: connecting Procore, matching projects, and how sending reports there is going
// (docs/INTEGRATIONS.md). Which forms go is set on each form.

/**
 * Procore stays hidden until Site Streak has passed Procore's sandbox checks (docs/INTEGRATIONS.md):
 * shown in local development (npm run dev), or in a build made with VITE_PROCORE=on. A company that
 * is already connected keeps seeing it either way.
 */
export const PROCORE_ON = import.meta.env.DEV || import.meta.env.VITE_PROCORE === 'on';

/** Whether this company sees Procore anywhere: switched on, or already connected. */
export function useProcoreShown(orgId: string) {
  const { data: conn } = useDocData(`${paths.connections(orgId)}/procore`, procoreConnectionSchema);
  return PROCORE_ON || !!conn;
}

const when = (ms: number) => new Date(ms).toLocaleString(locale(), { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

function SendLog({ orgId }: { orgId: string }) {
  const q = query(collection(db, paths.outbox(orgId)), orderBy('createdAt', 'desc'), limit(15));
  const { data: jobs } = useQueryData(q, `${orgId}/outbox`, outboxSchema);
  const [error, setError] = useState<string | null>(null);
  if (jobs.length === 0) return <p className="text-sm text-muted">Nothing sent yet. Reports from forms set to go to Procore will show here.</p>;
  return (
    <>
      <ul className="flex flex-col gap-1.5">
        {jobs.map((j) => (
          <li key={j.id} className="flex flex-col gap-1 rounded-btn border-2 border-card-line bg-cream px-3 py-2 text-sm">
            <span className="font-black">{j.label || j.submissionId}</span>
            {j.status === 'sent' && <span className="font-bold text-teal-shadow">Sent to Procore <CheckIcon label="done" />{j.sentAt ? ` ${when(j.sentAt.toMillis())}` : ''}</span>}
            {j.status === 'pending' && (
              <span className="font-bold text-muted">
                {j.attempts === 0 ? 'Sending…' : `Waiting to try again${j.nextAttemptAt ? ` at ${when(j.nextAttemptAt.toMillis())}` : ''}: ${j.lastError}`}
              </span>
            )}
            {j.status === 'failed' && <span className="font-bold text-coral-shadow">Couldn’t send: {j.lastError}</span>}
            {j.status !== 'sent' && j.attempts > 0 && (
              <button
                type="button"
                className="min-h-11 self-start font-bold underline"
                onClick={() => {
                  setError(null);
                  retrySend({ jobId: j.id }).catch((err: unknown) => setError(messageOf(err)));
                }}
              >
                Try again now
              </button>
            )}
          </li>
        ))}
      </ul>
      <ErrorNote>{error}</ErrorNote>
    </>
  );
}

/** Match each Site Streak project to one of the company's Procore projects. */
function ProjectMatching({ orgId, projects, matched }: { orgId: string; projects: (Project & { id: string })[]; matched: Record<string, number> }) {
  const [procore, setProcore] = useState<{ id: number; name: string }[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    procoreProjects()
      .then(({ data }) => setProcore(data.projects))
      .catch((err: unknown) => setError(messageOf(err)));
  }, []);
  if (error) return <ErrorNote>{error}</ErrorNote>;
  if (!procore) return <p className="text-sm text-muted">Loading your Procore projects…</p>;
  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm text-muted">Reports go to the Daily Log of the matching Procore project.</p>
      {projects.map((p) => (
        <Select
          key={p.id}
          label={p.name}
          value={String(matched[p.id] ?? '')}
          options={[{ value: '', label: 'Not matched' }, ...procore.map((pp) => ({ value: String(pp.id), label: pp.name }))]}
          onChange={(v) => {
            const next = { ...matched };
            if (v) next[p.id] = Number(v);
            else delete next[p.id];
            updateDoc(doc(db, paths.connections(orgId), 'procore'), { projects: next }).catch((err: unknown) => setError(messageOf(err)));
          }}
        />
      ))}
    </div>
  );
}

export function ProcoreConnection({ orgId, projects }: { orgId: string; projects: (Project & { id: string })[] }) {
  const now = useNow();
  const { data: conn } = useDocData(`${paths.connections(orgId)}/procore`, procoreConnectionSchema);
  const { data: choices } = useDocData(`${paths.connections(orgId)}/procoreChoices`, procoreChoicesSchema);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmOff, setConfirmOff] = useState(false);

  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  async function connect() {
    const { data } = await startProcoreLink();
    // Procore's sign-in opens in a new tab; this screen updates by itself once it's done.
    if (!window.open(data.url, '_blank', 'noopener')) window.location.assign(data.url);
  }

  const picking = !conn && choices && choices.expiresAt.toMillis() > now.getTime();

  return (
    <div className="flex flex-col gap-3 rounded-card border-2 border-card-line bg-white p-4">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="text-lg font-black">Procore</h3>
        {conn && <span className="text-sm font-black text-teal-shadow">Connected</span>}
      </div>

      {!conn && !picking && (
        <>
          <p className="text-sm text-muted">
            Send reports to your Procore projects’ Daily Logs, so nobody types them twice. First your Procore admin installs the Site Streak app in Procore
            (Company Admin → App Management → Install Custom App). Then connect here by signing in with your Procore login.
          </p>
          <Button variant="ink" disabled={busy} onClick={() => void run(connect)}>
            {busy ? 'Opening Procore…' : 'Connect Procore'}
          </Button>
        </>
      )}

      {picking && (
        <>
          <p className="text-sm">Your Procore login belongs to more than one company. Which one is yours?</p>
          {choices.companies.map((c) => (
            <Button key={c.id} variant="ghost" caps={false} disabled={busy} onClick={() => void run(() => chooseProcoreCompany({ companyId: c.id }))}>
              {c.name}
            </Button>
          ))}
        </>
      )}

      {conn && (
        <>
          <p className="text-sm">
            Connected to <b>{conn.companyName}</b> in Procore. Choose which forms go there in each form’s settings (Tasks tab).
          </p>
          <ProjectMatching orgId={orgId} projects={projects} matched={conn.projects} />
          <h4 className="pt-1 font-black">Sent lately</h4>
          <SendLog orgId={orgId} />
          <button type="button" disabled={busy} className="min-h-11 self-start text-sm font-bold text-coral-shadow underline" onClick={() => (confirmOff ? void run(() => disconnectProcore()) : setConfirmOff(true))}>
            {confirmOff ? 'Tap again to disconnect Procore' : 'Disconnect Procore'}
          </button>
        </>
      )}
      <ErrorNote>{error}</ErrorNote>
    </div>
  );
}

/** In the form editor: whether this form's reports go to Procore, when, and which numbers fill the Manpower entry. */
export function ProcoreFormSetting({ orgId, form, onChange }: { orgId: string; form: TemplateBody; onChange: (procore: ProcoreSend | null) => void }) {
  const { data: conn, loading } = useDocData(`${paths.connections(orgId)}/procore`, procoreConnectionSchema);
  if (loading) return null;
  if (!conn) return PROCORE_ON ? <p className="text-sm text-muted">Connect Procore in Settings → Connections to send this form’s reports there too.</p> : null;
  const send = form.procore;
  const reviewed = form.reviewRule !== 'none';
  const numbers = form.fields.filter((f) => f.type === 'number');
  return (
    <>
      <Check checked={!!send} onChange={(on) => onChange(on ? { target: 'dailyLog', when: 'sent', fields: {} } : null)}>
        Send its reports to Procore’s Daily Log
      </Check>
      {send && (
        <>
          <p className="-mt-1 text-sm text-muted">
            Each report becomes a Notes entry in that day’s Daily Log, with every answer and the photos, in the matching Procore project ({conn.companyName}).
          </p>
          {reviewed && (
            <Select
              label="Send it"
              value={send.when}
              options={[
                { value: 'sent', label: 'As soon as it’s sent' },
                { value: 'reviewed', label: 'Once it’s been reviewed' },
              ]}
              onChange={(v) => onChange({ ...send, when: v })}
            />
          )}
          {numbers.length > 0 && <span className="text-sm">Numbers that also fill a Manpower entry:</span>}
          {numbers.map((f) => (
            <Select
              key={f.id}
              label={f.label}
              value={send.fields[f.id] ?? ''}
              options={[
                { value: '', label: 'Just in the notes' },
                { value: 'workers', label: 'Manpower: number of workers' },
                { value: 'hours', label: 'Manpower: hours each' },
              ]}
              onChange={(v) => {
                const fields = { ...send.fields };
                if (v) fields[f.id] = v;
                else delete fields[f.id];
                onChange({ ...send, fields });
              }}
            />
          ))}
        </>
      )}
    </>
  );
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** On the Company tab, when Procore is connected: bring Procore projects in, and pick up changes. */
export function ProcoreProjectsImport({ orgId }: { orgId: string }) {
  const { data: conn } = useDocData(`${paths.connections(orgId)}/procore`, procoreConnectionSchema);
  const [picking, setPicking] = useState<{ id: number; name: string }[] | null>(null);
  const [chosen, setChosen] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (!conn) return null;
  const linked = new Set(Object.values(conn.projects));

  async function run(action: () => Promise<string>) {
    setBusy(true);
    setError(null);
    setNote(null);
    try {
      setNote(await action());
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  const open = () =>
    run(async () => {
      const { data } = await procoreProjects();
      const left = data.projects.filter((p) => !linked.has(p.id));
      setPicking(left);
      setChosen([]);
      return left.length ? '' : 'Every Procore project is already here.';
    });

  const bringIn = () =>
    run(async () => {
      const { data } = await importFromProcore({ procoreProjectIds: chosen });
      setPicking(null);
      return [
        `Brought in ${plural(data.imported, 'project', 'projects')} from Procore, with their locations as zones.`,
        data.checkTimeZone.length ? `Check the time zone of ${data.checkTimeZone.join(', ')} (Edit): Procore’s couldn’t be read.` : '',
      ].join(' ');
    });

  const refresh = () =>
    run(async () => {
      const { data } = await refreshFromProcore();
      const changes = [
        data.projectsRenamed ? plural(data.projectsRenamed, 'project renamed', 'projects renamed') : '',
        data.zonesRenamed ? plural(data.zonesRenamed, 'zone renamed', 'zones renamed') : '',
        data.zonesAdded ? plural(data.zonesAdded, 'new zone', 'new zones') : '',
      ].filter(Boolean);
      return [
        `Checked ${plural(data.projects, 'project', 'projects')} with Procore: ${changes.length ? changes.join(', ') : 'nothing has changed'}.`,
        data.missing.length ? `Not found in Procore any more: ${data.missing.join(', ')}.` : '',
      ].join(' ');
    });

  return (
    <div className="flex flex-col gap-2 rounded-card border-2 border-card-line bg-white p-4">
      <p className="text-sm text-muted">
        Connected to Procore ({conn.companyName}). Bring projects in from there, with their locations as zones; they’re matched for sending reports.
      </p>
      <div className="flex gap-2">
        <Button variant="ghost" caps={false} className="flex-1" disabled={busy} onClick={() => void open()}>
          Import from Procore
        </Button>
        {linked.size > 0 && (
          <Button variant="ghost" caps={false} className="flex-1" disabled={busy} onClick={() => void refresh()}>
            Refresh from Procore
          </Button>
        )}
      </div>
      {picking && picking.length > 0 && (
        <div className="flex flex-col gap-1 rounded-btn bg-cream p-3">
          {picking.map((p) => (
            <Check key={p.id} checked={chosen.includes(p.id)} onChange={(on) => setChosen((c) => (on ? [...c, p.id] : c.filter((x) => x !== p.id)))}>
              <span className="font-normal">{p.name}</span>
            </Check>
          ))}
          <div className="flex gap-2 pt-1">
            <Button variant="ink" className="flex-1" disabled={busy || chosen.length === 0} onClick={() => void bringIn()}>
              {busy ? 'Bringing in…' : `Bring in ${chosen.length || ''}`.trim()}
            </Button>
            <Button variant="ghost" disabled={busy} onClick={() => setPicking(null)}>
              Cancel
            </Button>
          </div>
        </div>
      )}
      {busy && !picking && <p className="text-sm text-muted">Talking to Procore…</p>}
      {note && (
        <p role="status" className="text-sm font-bold text-teal-shadow">
          {note}
        </p>
      )}
      <ErrorNote>{error}</ErrorNote>
    </div>
  );
}
