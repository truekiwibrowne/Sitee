import { useEffect, useState } from 'react';
import { collection, documentId, getDocs, limit, orderBy, query } from 'firebase/firestore';
import { DOWNLOAD_FREE_BYTES, REMINDER_EMAILS_PER_DAY, gb, monthPace, paths, STORAGE_FREE_BYTES, storageWarnings, usageDaySchema, type UsageDay } from '@site-streak/shared';
import { db } from './firebase';
import { when } from './ui';

// Usage numbers (docs/BACK_OF_HOUSE.md, part 2), from the daily counts the hourly job writes to
// ops/metrics/days. Real companies only. Read once when opened.

const DAYS = 84; // 12 weeks.

/** Storage warnings, plainly, for the top of a page. */
export function StorageWarnings({ day }: { day: UsageDay | undefined }) {
  const warnings = day ? storageWarnings(day) : [];
  if (warnings.length === 0) return null;
  return (
    <div role="alert" className="mb-4 max-w-3xl border border-bad p-3 text-bad">
      <b>Photo storage is nearing the free limit</b> (counted for {day!.date}):
      <ul className="mt-1 list-disc pl-5">
        {warnings.map((w) => (
          <li key={w}>{w}</li>
        ))}
      </ul>
    </div>
  );
}

export function useUsageDays(count = DAYS) {
  const [state, setState] = useState<{ days: UsageDay[]; loading: boolean; error: string | null }>({ days: [], loading: true, error: null });
  useEffect(() => {
    getDocs(query(collection(db, paths.usageDays), orderBy('date', 'desc'), limit(count))).then(
      (snap) =>
        setState({
          // Oldest first, for the charts.
          days: snap.docs.flatMap((d) => {
            const parsed = usageDaySchema.safeParse(d.data());
            return parsed.success ? [parsed.data] : [];
          }).reverse(),
          loading: false,
          error: null,
        }),
      (err: Error) => setState({ days: [], loading: false, error: err.message }),
    );
  }, [count]);
  return state;
}

const sum = (days: UsageDay[], key: keyof UsageDay) => days.reduce((n, d) => n + (d[key] as number), 0);
const pct = (part: number, whole: number) => (whole ? `${Math.round((part / whole) * 100)}%` : '–');

/** Plain bars, one per day, the latest in blue. */
function Bars({ title, days, value, format = String }: { title: string; days: UsageDay[]; value: (d: UsageDay) => number; format?: (n: number) => string }) {
  const values = days.map(value);
  const max = Math.max(1, ...values);
  const w = 100 / Math.max(values.length, 1);
  const last = days.at(-1);
  return (
    <figure>
      <figcaption className="flex justify-between">
        <span className="font-semibold">{title}</span>
        <span className="text-muted">
          {last ? `${format(value(last))} on ${last.date}` : ''} · most {format(max)}
        </span>
      </figcaption>
      <svg viewBox="0 0 100 30" preserveAspectRatio="none" className="mt-1 h-24 w-full border-b border-line" role="img" aria-label={`${title}, daily for ${days.length} days`}>
        {values.map((v, i) => (
          <rect key={days[i]!.date} x={i * w + w * 0.15} width={w * 0.7} y={30 - (v / max) * 30} height={(v / max) * 30} className={i === values.length - 1 ? 'fill-accent' : 'fill-muted'}>
            <title>{`${days[i]!.date}: ${format(v)}`}</title>
          </rect>
        ))}
      </svg>
      <div className="flex justify-between text-xs text-muted">
        <span>{days[0]?.date}</span>
        <span>{last?.date}</span>
      </div>
    </figure>
  );
}

function Row({ label, values }: { label: string; values: (string | number)[] }) {
  return (
    <tr className="border-b border-line">
      <td className="py-1 pr-4">{label}</td>
      {values.map((v, i) => (
        <td key={i} className="py-1 pr-4 text-right tabular-nums">
          {v}
        </td>
      ))}
    </tr>
  );
}

/** Resend's free plan: 100 emails a day, 3,000 a month. */
const EMAIL_FREE_PER_DAY = 100;
const EMAIL_KINDS = [
  ['reminders', 'Reminders'],
  ['account', 'Account'],
  ['invite', 'Invites'],
  ['newTicket', 'Ticket alerts'],
] as const;

/**
 * Emails sent each UTC day, from the counters the functions keep in ops/mail/days (ticket replies
 * aren't counted there). Reminders stop at their own daily cap; past ~80 a day in all, it's time
 * for Resend's paid plan.
 */
function EmailCounts() {
  const [days, setDays] = useState<{ day: string; counts: Record<string, number> }[] | null>(null);
  useEffect(() => {
    getDocs(query(collection(db, 'ops/mail/days'), orderBy(documentId(), 'desc'), limit(7))).then(
      (snap) => setDays(snap.docs.map((d) => ({ day: d.id, counts: d.data() as Record<string, number> }))),
      () => setDays([]),
    );
  }, []);
  if (!days) return null;
  return (
    <>
      <h3 className="mt-4 font-semibold">Emails (Resend free plan: {EMAIL_FREE_PER_DAY} a day; reminders stop at {REMINDER_EMAILS_PER_DAY})</h3>
      {days.length === 0 ? (
        <p className="mt-1 text-muted">None counted yet.</p>
      ) : (
        <table className="mt-1 w-full max-w-2xl border-collapse">
          <thead>
            <tr className="border-b border-line text-left text-muted">
              <th className="py-1.5 pr-4 font-normal">UTC day</th>
              {EMAIL_KINDS.map(([, label]) => (
                <th key={label} className="py-1.5 pr-4 text-right font-normal">{label}</th>
              ))}
              <th className="py-1.5 pr-4 text-right font-normal">All</th>
            </tr>
          </thead>
          <tbody>
            {days.map(({ day, counts }) => {
              const all = EMAIL_KINDS.reduce((n, [key]) => n + (counts[key] ?? 0), 0);
              return <Row key={day} label={day} values={[...EMAIL_KINDS.map(([key]) => counts[key] ?? 0), all >= 80 ? `${all} (near the limit)` : all]} />;
            })}
          </tbody>
        </table>
      )}
    </>
  );
}

export function UsagePage() {
  const { days, loading, error } = useUsageDays();
  if (error) return <p className="text-bad">Couldn’t load usage: {error}</p>;
  if (loading) return <p className="text-muted">Loading…</p>;
  const latest = days.at(-1);
  if (!latest) {
    return (
      <section>
        <h2 className="text-base font-semibold">Usage</h2>
        <p className="mt-2 text-muted">No days counted yet. The hourly job counts each day just after midnight UTC.</p>
        <EmailCounts />
      </section>
    );
  }
  const week = days.slice(-7);
  const month = days.slice(-30);

  return (
    <section className="max-w-5xl">
      <h2 className="text-base font-semibold">Usage</h2>
      <p className="mt-1 text-muted">
        Real companies only (no demo visitors or office TVs). Counted once a day for the UTC day just finished; latest is {latest.date}, counted {when(latest.countedAt.toMillis())}. “Seen” means the app was open, from each sign-in account.
      </p>

      <table className="mt-4 w-full max-w-2xl border-collapse">
        <thead>
          <tr className="border-b border-line text-left text-muted">
            <th className="py-1.5 pr-4 font-normal" />
            <th className="py-1.5 pr-4 text-right font-normal">Day</th>
            <th className="py-1.5 pr-4 text-right font-normal">7 days</th>
            <th className="py-1.5 pr-4 text-right font-normal">30 days</th>
          </tr>
        </thead>
        <tbody>
          <Row label="People seen" values={[latest.activeDay, latest.active7, latest.active30]} />
          <Row label="Companies with someone seen" values={[latest.companiesDay, latest.companies7, latest.companies30]} />
          <Row label="Reports sent" values={[latest.reports, sum(week, 'reports'), sum(month, 'reports')]} />
          <Row label="Lessons and training passed" values={[latest.lessons, sum(week, 'lessons'), sum(month, 'lessons')]} />
          <Row label="New people" values={[latest.newPeople, sum(week, 'newPeople'), sum(month, 'newPeople')]} />
          <Row label="New companies" values={[latest.newCompanies, sum(week, 'newCompanies'), sum(month, 'newCompanies')]} />
        </tbody>
      </table>

      <EmailCounts />

      <StorageWarnings day={latest} />
      <h3 className="mt-4 font-semibold">Photo storage (free: {gb(STORAGE_FREE_BYTES)} stored, {gb(DOWNLOAD_FREE_BYTES)} downloaded a month)</h3>
      <table className="mt-1 w-full max-w-2xl border-collapse">
        <tbody>
          <Row label="Stored" values={[latest.storageBytes === null ? 'Not available' : `${gb(latest.storageBytes)} (${pct(latest.storageBytes, STORAGE_FREE_BYTES)} of free)`]} />
          <Row
            label="Downloaded this month"
            values={[
              latest.downloadBytesMonth === null
                ? 'Not available'
                : `${gb(latest.downloadBytesMonth)}, on track for ${gb(monthPace(latest.downloadBytesMonth, latest.date))} (${pct(monthPace(latest.downloadBytesMonth, latest.date), DOWNLOAD_FREE_BYTES)} of free)`,
            ]}
          />
        </tbody>
      </table>
      {latest.storageBytes === null && <p className="mt-1 text-muted">“Not available”: the count couldn’t read Cloud Monitoring (always so on the emulators). Check the hourly job’s logs.</p>}

      <table className="mt-4 w-full max-w-2xl border-collapse">
        <tbody>
          <Row label="People in companies" values={[latest.people]} />
          <Row label="Companies" values={[latest.companies]} />
          <Row label="Signed up, not in a company yet" values={[latest.noCompany]} />
          <Row label="Seen in the last 7 days, of all people in companies" values={[pct(latest.active7, latest.people)]} />
          <Row label="Retention: of the people who signed up 4–5 weeks ago, seen this week" values={[`${latest.retained} of ${latest.cohort} (${pct(latest.retained, latest.cohort)})`]} />
        </tbody>
      </table>

      <div className="mt-6 grid gap-6 md:grid-cols-2">
        <Bars title="People seen each day" days={days} value={(d) => d.activeDay} />
        <Bars title="Reports sent each day" days={days} value={(d) => d.reports} />
        <Bars title="Companies with someone seen" days={days} value={(d) => d.companiesDay} />
        <Bars title="New people each day" days={days} value={(d) => d.newPeople} />
        <Bars title="Lessons and training passed" days={days} value={(d) => d.lessons} />
        <Bars title="Stored (GB)" days={days} value={(d) => (d.storageBytes ?? 0) / 1024 ** 3} format={(n) => `${n.toFixed(2)} GB`} />
        <Bars title="Downloaded this month (GB)" days={days} value={(d) => (d.downloadBytesMonth ?? 0) / 1024 ** 3} format={(n) => `${n.toFixed(1)} GB`} />
        <Bars title="Retention (4–5 week cohort)" days={days} value={(d) => (d.cohort ? Math.round((d.retained / d.cohort) * 100) : 0)} format={(n) => `${n}%`} />
      </div>
    </section>
  );
}
