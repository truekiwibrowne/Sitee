import { useEffect, useState } from 'react';
import { httpsCallable } from 'firebase/functions';
import { WEB_TRAFFIC_RANGES, type WebTraffic, type WebTrafficRange, type WebTrafficRow } from '@site-streak/shared';
import { functions } from './firebase';
import { ghost, primary } from './ui';

// Website traffic (docs/BACK_OF_HOUSE.md): visits to sitestreak.app from Cloudflare Web
// Analytics, asked for by the staffWebTraffic Cloud Function each time the page opens.

const num = (n: number) => n.toLocaleString();
const day = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });

function Top({ title, rows }: { title: string; rows: WebTrafficRow[] }) {
  return (
    <div>
      <h3 className="font-semibold">{title}</h3>
      {rows.length === 0 ? (
        <p className="text-muted">None yet.</p>
      ) : (
        <table className="mt-1 w-full border-collapse">
          <thead>
            <tr className="border-b border-line text-left text-muted">
              <th className="py-1 pr-4 font-normal" />
              <th className="py-1 pr-4 text-right font-normal">Visits</th>
              <th className="py-1 text-right font-normal">Page views</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.label} className="border-b border-line">
                <td className="max-w-64 truncate py-1 pr-4" title={r.label}>
                  {r.label}
                </td>
                <td className="py-1 pr-4 text-right tabular-nums">{num(r.visits)}</td>
                <td className="py-1 text-right tabular-nums">{num(r.pageViews)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

export function WebsitePage() {
  const [days, setDays] = useState<WebTrafficRange>(7);
  const [state, setState] = useState<{ days: WebTrafficRange; data: WebTraffic | null; error: string | null } | null>(null);
  useEffect(() => {
    let live = true;
    httpsCallable<{ days: WebTrafficRange }, WebTraffic>(functions, 'staffWebTraffic')({ days }).then(
      (r) => live && setState({ days, data: r.data, error: null }),
      (err: Error) => live && setState({ days, data: null, error: err.message }),
    );
    return () => {
      live = false;
    };
  }, [days]);
  const current = state?.days === days ? state : null;
  const data = current?.data;
  const most = data?.configured ? Math.max(1, ...data.byDay.map((d) => d.visits)) : 1;

  return (
    <div className="max-w-4xl">
      <h2 className="text-base font-semibold">Website</h2>
      <p className="text-muted">Visits to sitestreak.app, from Cloudflare Web Analytics (no cookies). Days are UTC; today is still counting.</p>
      <div className="mt-3 flex gap-2">
        {WEB_TRAFFIC_RANGES.map((r) => (
          <button key={r} type="button" className={r === days ? primary : ghost} onClick={() => setDays(r)}>
            Last {r} days
          </button>
        ))}
      </div>

      {!current ? (
        <p className="mt-4 text-muted">Asking Cloudflare…</p>
      ) : current.error ? (
        <p className="mt-4 text-bad">{current.error}</p>
      ) : !data?.configured ? (
        <p className="mt-4">
          Not connected to Cloudflare yet. Set CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_SITE_TAG in functions/.env.sitee-eeac7 and the CLOUDFLARE_ANALYTICS_TOKEN secret, then deploy staffWebTraffic (docs/BACK_OF_HOUSE.md).
        </p>
      ) : (
        <>
          <p className="mt-4">
            <b className="tabular-nums">{num(data.totals.visits)}</b> visits and <b className="tabular-nums">{num(data.totals.pageViews)}</b> page views, {day(data.from)} to {day(data.to)}.
          </p>
          <table className="mt-3 w-full max-w-2xl border-collapse">
            <thead>
              <tr className="border-b border-line text-left text-muted">
                <th className="py-1 pr-4 font-normal">Day</th>
                <th className="py-1 pr-4 text-right font-normal">Visits</th>
                <th className="py-1 pr-4 text-right font-normal">Page views</th>
                <th className="w-1/2 py-1 font-normal" />
              </tr>
            </thead>
            <tbody>
              {[...data.byDay].reverse().map((d) => (
                <tr key={d.date} className="border-b border-line">
                  <td className="py-1 pr-4 whitespace-nowrap">{day(d.date)}</td>
                  <td className="py-1 pr-4 text-right tabular-nums">{num(d.visits)}</td>
                  <td className="py-1 pr-4 text-right tabular-nums">{num(d.pageViews)}</td>
                  <td className="py-1">
                    <div className="h-2 bg-text" style={{ width: `${(d.visits / most) * 100}%` }} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="mt-6 grid gap-6 md:grid-cols-2">
            <Top title="Pages" rows={data.pages} />
            <Top title="Came from" rows={data.referrers} />
            <Top title="Countries" rows={data.countries} />
            <Top title="Devices" rows={data.devices} />
          </div>
        </>
      )}
    </div>
  );
}
