import { useCallback, useEffect, useState } from 'react';
import { collection, getDocs, limit, orderBy, query } from 'firebase/firestore';
import { deviceSchema, paths, ROLE_LABEL, RUNTIME_LABEL, versionDate, type Device } from '@site-streak/shared';
import { db } from './firebase';
import { ghost, when } from './ui';

// Versions and devices (docs/BACK_OF_HOUSE.md, part 3), from the daily check-ins in devices/.
// Read once when opened (not live), newest first, to keep reads low.

type Row = Device & { id: string };
const LOAD = 2000;
const DAY = 86_400_000;
const PLATFORM_LABEL: Record<Device['platform'], string> = { ios: 'iPhone / iPad', android: 'Android', desktop: 'Computer', other: 'Other' };

function useDevices() {
  const [state, setState] = useState<{ rows: Row[]; loading: boolean; error: string | null; at: number }>({ rows: [], loading: true, error: null, at: 0 });
  const load = useCallback(() => {
    getDocs(query(collection(db, paths.devices), orderBy('lastSeen', 'desc'), limit(LOAD))).then(
      (snap) =>
        setState({
          rows: snap.docs.flatMap((d) => {
            const parsed = deviceSchema.safeParse(d.data());
            return parsed.success ? [{ ...parsed.data, id: d.id }] : [];
          }),
          loading: false,
          error: null,
          at: Date.now(),
        }),
      (err: Error) => setState({ rows: [], loading: false, error: err.message, at: Date.now() }),
    );
  }, []);
  useEffect(load, [load]);
  return { ...state, reload: load };
}

/** Counts by key, biggest first. */
function countBy<T>(rows: T[], key: (r: T) => string) {
  const counts = new Map<string, number>();
  for (const r of rows) counts.set(key(r), (counts.get(key(r)) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

function CountTable({ title, rows, total }: { title: string; rows: [string, number][]; total: number }) {
  return (
    <section>
      <h3 className="font-semibold">{title}</h3>
      <table className="mt-1 w-full border-collapse">
        <tbody>
          {rows.map(([label, n]) => (
            <tr key={label} className="border-b border-line">
              <td className="py-1 pr-3">{label}</td>
              <td className="py-1 pr-3 text-right tabular-nums">{n}</td>
              <td className="w-12 py-1 text-right text-muted tabular-nums">{total ? Math.round((n / total) * 100) : 0}%</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

export function DevicesPage() {
  const { rows, loading, error, at, reload } = useDevices();
  const [days, setDays] = useState(30);
  const [withDemo, setWithDemo] = useState(false);

  if (error) return <p className="text-bad">Couldn’t load devices: {error}</p>;
  if (loading) return <p className="text-muted">Loading…</p>;

  const shown = rows.filter((r) => (withDemo || !r.demo) && at - r.lastSeen.toMillis() <= days * DAY);
  const total = shown.length;
  const versions = countBy(shown, (r) => r.appVersion).sort((a, b) => versionDate(b[0]).localeCompare(versionDate(a[0])) || b[1] - a[1]);
  const latest = versions[0]?.[0];
  const behind = shown.filter((r) => r.appVersion !== latest).length;

  return (
    <section className="max-w-5xl">
      <h2 className="text-base font-semibold">Versions & devices</h2>
      <div className="mt-3 flex flex-wrap items-center gap-4">
        <label className="flex items-center gap-1.5">
          Seen in the last
          <select className="h-8 border border-line bg-white px-1.5" value={days} onChange={(e) => setDays(Number(e.target.value))}>
            {[1, 7, 30, 90].map((d) => (
              <option key={d} value={d}>
                {d === 1 ? 'day' : `${d} days`}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-1.5">
          <input type="checkbox" checked={withDemo} onChange={(e) => setWithDemo(e.target.checked)} />
          Include demo visitors
        </label>
        <span className="text-muted">
          {total} devices · loaded {when(at)}
        </span>
        <button type="button" className={ghost} onClick={reload}>
          Reload
        </button>
      </div>
      {rows.length >= LOAD && <p className="mt-1 text-muted">Showing the {LOAD} most recently seen devices only.</p>}

      {total === 0 ? (
        <p className="mt-4 text-muted">No devices have checked in for this period.</p>
      ) : (
        <>
          <p className="mt-4">
            <b>{latest}</b> is the newest version seen. {behind === 0 ? 'Every device is on it.' : `${behind} of ${total} devices (${Math.round((behind / total) * 100)}%) are on older versions.`}
          </p>
          <div className="mt-4 grid gap-6 md:grid-cols-2">
            <CountTable title="App versions" rows={versions} total={total} />
            <CountTable title="Devices" rows={countBy(shown, (r) => PLATFORM_LABEL[r.platform])} total={total} />
            <CountTable title="Installed app or browser" rows={countBy(shown, (r) => RUNTIME_LABEL[r.runtime])} total={total} />
            <CountTable title="Countries (from the IP address; before 16 Nov, the language setting)" rows={countBy(shown, (r) => r.country ?? 'Not set')} total={total} />
            <CountTable title="Time zones" rows={countBy(shown, (r) => r.timezone)} total={total} />
            <CountTable title="Roles" rows={countBy(shown, (r) => (r.role ? ROLE_LABEL[r.role] : 'No company yet'))} total={total} />
          </div>

          <h3 className="mt-6 font-semibold">Most recent check-ins</h3>
          <table className="mt-1 w-full border-collapse">
            <thead>
              <tr className="border-b border-line text-left text-muted">
                <th className="py-1.5 pr-3 font-normal">Last seen</th>
                <th className="py-1.5 pr-3 font-normal">Version</th>
                <th className="py-1.5 pr-3 font-normal">Device</th>
                <th className="py-1.5 pr-3 font-normal">App or browser</th>
                <th className="py-1.5 pr-3 font-normal">Time zone</th>
                <th className="py-1.5 pr-3 font-normal">Country</th>
                <th className="py-1.5 pr-3 font-normal">Company</th>
                <th className="py-1.5 font-normal">Role</th>
              </tr>
            </thead>
            <tbody>
              {shown.slice(0, 50).map((r) => (
                <tr key={r.id} className="border-b border-line">
                  <td className="py-1 pr-3 whitespace-nowrap tabular-nums">{when(r.lastSeen.toMillis())}</td>
                  <td className={`py-1 pr-3 whitespace-nowrap ${r.appVersion !== latest ? 'text-bad' : ''}`}>{r.appVersion}</td>
                  <td className="py-1 pr-3">{PLATFORM_LABEL[r.platform]}</td>
                  <td className="py-1 pr-3">{RUNTIME_LABEL[r.runtime]}</td>
                  <td className="py-1 pr-3">{r.timezone}</td>
                  <td className="py-1 pr-3">{r.country ?? ''}</td>
                  <td className="py-1 pr-3 font-mono text-xs">{r.demo ? 'demo' : (r.orgId ?? '')}</td>
                  <td className="py-1">{r.role ? ROLE_LABEL[r.role] : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </section>
  );
}
