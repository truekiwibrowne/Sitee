import { useEffect, useState, type ReactNode } from 'react';
import { collection, getDocs, limit, orderBy, query, where } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import {
  ADD_ON_LABEL,
  ADD_ONS,
  CATEGORY_LABEL,
  FREQUENCY_LABEL,
  lookLogSchema,
  paths,
  ROLE_LABEL,
  type CompaniesList,
  type CompanyDetail,
  type AddOn,
  type Frequency,
  type LookLog,
} from '@site-streak/shared';
import { db, functions } from './firebase';
import { field, ghost, link, when } from './ui';

// Companies, read-only (docs/BACK_OF_HOUSE.md, part 4). Everything comes from the staffCompanies
// and staffCompany Cloud Functions; opening a company logs the look (shown at the bottom). The one
// change staff can make is switching a paid add-on on or off (staffSetAddOn), which is logged too.

const date = (ms: number | null) => (ms ? new Date(ms).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '–');

/** One call per company open, even when React runs effects twice in development: each open is one logged look. */
const opening = new Map<string, Promise<CompanyDetail>>();
function openCompany(orgId: string) {
  let call = opening.get(orgId);
  if (!call) {
    call = httpsCallable<{ orgId: string }, CompanyDetail>(functions, 'staffCompany')({ orgId }).then((r) => r.data);
    opening.set(orgId, call);
    void call.finally(() => setTimeout(() => opening.delete(orgId), 1000)).catch(() => undefined);
  }
  return call;
}

function useCall<T>(run: () => Promise<T>, key: string) {
  const [state, setState] = useState<{ key: string; data: T | null; error: string | null }>({ key: '', data: null, error: null });
  useEffect(() => {
    let live = true;
    run().then(
      (data) => live && setState({ key, data, error: null }),
      (err: Error) => live && setState({ key, data: null, error: err.message }),
    );
    return () => {
      live = false;
    };
    // `key` says when to call again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return state.key === key ? state : { key, data: null, error: null };
}

function useLooks(orgId: string | null) {
  const [looks, setLooks] = useState<(LookLog & { id: string })[]>([]);
  useEffect(() => {
    const q = orgId ? query(collection(db, paths.looks), where('orgId', '==', orgId)) : query(collection(db, paths.looks), orderBy('at', 'desc'), limit(20));
    void getDocs(q).then(
      (snap) =>
        setLooks(
          snap.docs
            .flatMap((d) => {
              const parsed = lookLogSchema.safeParse(d.data());
              return parsed.success ? [{ ...parsed.data, id: d.id }] : [];
            })
            .sort((a, b) => b.at.toMillis() - a.at.toMillis())
            .slice(0, 20),
        ),
      () => setLooks([]),
    );
  }, [orgId]);
  return looks;
}

function Table({ head, children }: { head: string[]; children: ReactNode }) {
  return (
    <table className="mt-1 w-full border-collapse">
      <thead>
        <tr className="border-b border-line text-left text-muted">
          {head.map((h) => (
            <th key={h} className="py-1.5 pr-3 font-normal">
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>{children}</tbody>
    </table>
  );
}

const td = 'py-1 pr-3 align-top';

function Looks({ orgId, go }: { orgId: string | null; go: (to: string) => void }) {
  const looks = useLooks(orgId);
  return (
    <section className="mt-6">
      <h3 className="font-semibold">{orgId ? 'Looks at this company' : 'Recent looks at companies'}</h3>
      <p className="text-muted">Every time someone opens a company here, it’s logged. Nobody can change or delete these lines.</p>
      {looks.length === 0 ? (
        <p className="mt-1 text-muted">None yet.</p>
      ) : (
        <Table head={['When', 'Who', 'Company', 'Changed']}>
          {looks.map((l) => (
            <tr key={l.id} className="border-b border-line">
              <td className={`${td} whitespace-nowrap tabular-nums`}>{when(l.at.toMillis())}</td>
              <td className={td}>{l.staffEmail || l.staffUid}</td>
              <td className={td}>
                {orgId ? (
                  l.orgName
                ) : (
                  <button type="button" className={link} onClick={() => go(`/companies/${l.orgId}`)}>
                    {l.orgName}
                  </button>
                )}
              </td>
              <td className={td}>{l.change ?? ''}</td>
            </tr>
          ))}
        </Table>
      )}
    </section>
  );
}

function CompanyList({ go }: { go: (to: string) => void }) {
  const { data, error } = useCall(() => httpsCallable<void, CompaniesList>(functions, 'staffCompanies')().then((r) => r.data), 'list');
  const [search, setSearch] = useState('');
  if (error) return <p className="text-bad">Couldn’t load companies: {error}</p>;
  if (!data) return <p className="text-muted">Loading…</p>;
  const shown = data.companies.filter((c) => c.name.toLowerCase().includes(search.trim().toLowerCase()));
  return (
    <section className="max-w-6xl">
      <h2 className="text-base font-semibold">Companies</h2>
      <p className="mt-1 text-muted">Read-only. Opening a company is logged. Names and counts here aren’t.</p>
      <div className="mt-3 flex flex-wrap items-center gap-4">
        <input className={`${field} w-64`} placeholder="Search by name" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search companies" />
        <span className="text-muted">
          {data.companies.length} companies · {data.demoSandboxes} demo sandboxes right now (not listed)
        </span>
      </div>
      <Table head={['Company', 'Created', 'People', 'Projects', 'Last active', 'Dashboard', 'Open leagues', 'Procore', 'Add-ons']}>
        {shown.map((c) => (
          <tr key={c.id} className="border-b border-line hover:bg-faint">
            <td className={td}>
              <button type="button" className={link} onClick={() => go(`/companies/${c.id}`)}>
                {c.name}
              </button>
            </td>
            <td className={`${td} whitespace-nowrap`}>{date(c.createdAt)}</td>
            <td className={`${td} text-right tabular-nums`}>{c.people}</td>
            <td className={`${td} text-right tabular-nums`}>{c.projects}</td>
            <td className={`${td} whitespace-nowrap`}>{c.lastActiveAt ? when(c.lastActiveAt) : '–'}</td>
            <td className={td}>{c.dashboardOn ? 'On' : ''}</td>
            <td className={td}>{c.openLeague ? 'On' : ''}</td>
            <td className={td}>{c.procore ?? ''}</td>
            <td className={td}>{c.addOns.map((a) => ADD_ON_LABEL[a]).join(', ')}</td>
          </tr>
        ))}
      </Table>
      {shown.length === 0 && <p className="mt-2 text-muted">No companies match.</p>}
      <Looks orgId={null} go={go} />
    </section>
  );
}

/** Paid add-ons (docs/PLAN.md item 19): on or off, one button each. Each switch is logged. */
function AddOns({ orgId, on }: { orgId: string; on: AddOn[] }) {
  const [list, setList] = useState(on);
  const [busy, setBusy] = useState<AddOn | null>(null);
  const [error, setError] = useState<string | null>(null);
  const flip = async (addOn: AddOn) => {
    const next = !list.includes(addOn);
    if (!window.confirm(`Switch the ${ADD_ON_LABEL[addOn].toLowerCase()} add-on ${next ? 'on' : 'off'} for this company?`)) return;
    setBusy(addOn);
    setError(null);
    try {
      await httpsCallable(functions, 'staffSetAddOn')({ orgId, addOn, on: next });
      setList((l) => (next ? [...l, addOn] : l.filter((a) => a !== addOn)));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  };
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2">
      <span>Add-ons:</span>
      {ADD_ONS.map((a) => (
        <button key={a} type="button" className={ghost} disabled={busy !== null} onClick={() => void flip(a)}>
          {ADD_ON_LABEL[a]}: {list.includes(a) ? 'on' : 'off'} ({list.includes(a) ? 'switch off' : 'switch on'})
        </button>
      ))}
      {error && <span className="text-bad">{error}</span>}
    </div>
  );
}

function CompanyPage({ orgId, go }: { orgId: string; go: (to: string) => void }) {
  const { data, error } = useCall(() => openCompany(orgId), orgId);
  const back = (
    <button type="button" className={link} onClick={() => go('/companies')}>
      ← All companies
    </button>
  );
  if (error) {
    return (
      <section>
        {back}
        <p className="mt-2 text-bad">Couldn’t open it: {error}</p>
      </section>
    );
  }
  if (!data) return <p className="text-muted">Opening (and logging the look)…</p>;
  const { company: c } = data;
  return (
    <section className="max-w-6xl">
      {back}
      <h2 className="mt-2 text-base font-semibold">{c.name}</h2>
      <p className="text-muted">
        <span className="font-mono text-xs">{c.id}</span> · created {date(c.createdAt)} · last active {c.lastActiveAt ? when(c.lastActiveAt) : 'never'} · read-only, and this look was logged
      </p>
      <p className="mt-1">
        Dashboard {c.dashboardOn ? 'on' : 'off'} · open leagues {c.openLeague ? 'on' : 'off'} · Procore {c.procore ? `connected to ${c.procore}` : 'not connected'} · daily XP cap {c.dailyXpCap}
      </p>
      <AddOns orgId={orgId} on={c.addOns} />

      <div className="mt-5 grid gap-6 lg:grid-cols-2">
        <section>
          <h3 className="font-semibold">Projects and zones ({data.projects.length})</h3>
          <Table head={['Project', 'Time zone', 'Zones']}>
            {data.projects.map((p) => (
              <tr key={p.id} className="border-b border-line">
                <td className={td}>{p.name}</td>
                <td className={td}>{p.timezone}</td>
                <td className={td}>{p.zones.join(', ') || '–'}</td>
              </tr>
            ))}
          </Table>
        </section>
        <section>
          <h3 className="font-semibold">People ({data.people.length})</h3>
          <Table head={['Name', 'Role', 'Last active']}>
            {data.people.map((p) => (
              <tr key={p.id} className="border-b border-line">
                <td className={td}>{p.name}</td>
                <td className={td}>{ROLE_LABEL[p.role] ?? p.role}</td>
                <td className={`${td} whitespace-nowrap`}>{p.lastActiveAt ? when(p.lastActiveAt) : 'never'}</td>
              </tr>
            ))}
          </Table>
        </section>
        <section>
          <h3 className="font-semibold">Forms and lessons ({data.forms.length})</h3>
          <Table head={['Name', 'Type', 'For', 'How often', 'On']}>
            {data.forms.map((f) => (
              <tr key={f.id} className="border-b border-line">
                <td className={td}>{f.name}</td>
                <td className={td}>{CATEGORY_LABEL[f.category] ?? f.category}</td>
                <td className={td}>{ROLE_LABEL[f.role] ?? f.role}</td>
                <td className={td}>{FREQUENCY_LABEL[f.frequency as Frequency] ?? f.frequency}</td>
                <td className={td}>{f.active ? 'Yes' : 'No'}</td>
              </tr>
            ))}
          </Table>
        </section>
        <section>
          <h3 className="font-semibold">Recent reports ({data.reports.length})</h3>
          <p className="text-muted">Which form, when, where and by whom. Never what’s in them.</p>
          <Table head={['Received', 'Form', 'Zone', 'By']}>
            {data.reports.map((r) => (
              <tr key={r.id} className="border-b border-line">
                <td className={`${td} whitespace-nowrap tabular-nums`}>{when(r.at)}</td>
                <td className={td}>{r.form}</td>
                <td className={td}>{r.zone ?? '–'}</td>
                <td className={td}>{r.by}</td>
              </tr>
            ))}
          </Table>
        </section>
      </div>
      <Looks orgId={orgId} go={go} />
    </section>
  );
}

export function CompaniesPage({ path, go }: { path: string; go: (to: string) => void }) {
  const orgId = path.startsWith('/companies/') ? decodeURIComponent(path.slice('/companies/'.length)) : null;
  return orgId ? <CompanyPage orgId={orgId} go={go} /> : <CompanyList go={go} />;
}
