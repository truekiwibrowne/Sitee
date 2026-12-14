import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { collection } from 'firebase/firestore';
import {
  addDays,
  dayLabel,
  exportFileName,
  exportProjectIds,
  formerMemberSchema,
  localDateIn,
  mainReview,
  orgSchema,
  paths,
  projectSchema,
  safeFileName,
  taskTemplateSchema,
  userSchema,
  zoneSchema,
  type ExportReport,
  type Role,
} from '@site-streak/shared';
import { useAuth } from '../auth/AuthProvider';
import { db } from '../lib/firebase';
import { useDocData, useQueryData } from '../data/useFirestore';
import { Button } from '../ui/Button';
import { ErrorNote, Select } from '../ui/Field';
import { ChevronIcon, LockIcon } from '../ui/Icons';
import { loadReports } from './loadReports';
import { loadLogo, type Logo } from './logo';
import { dateOrder } from '../lib/dates';
import { DateField } from '../ui/DateField';

// Export reports (docs/PLAN.md item 13, the exporting add-on): pick a project, a form and the days;
// then Excel, CSV, one PDF of them all, or a PDF of one. Company admins can export every project;
// project and construction managers their own projects. Built on the phone or computer, nothing stored.

const ALL = '';
/** A whole-range PDF fetches every photo; past this many reports, ask for a narrower choice. */
const PDF_MAX = 150;
/** The list on screen; the files hold every report. */
const LIST_MAX = 100;

const firstOfMonth = (day: string) => `${day.slice(0, 8)}01`;
function lastMonth(today: string) {
  const end = addDays(firstOfMonth(today), -1);
  return { from: firstOfMonth(end), to: end };
}

export function ExportScreen({ orgId, onBack }: { orgId: string; onBack: () => void }) {
  const { user, claims } = useAuth();
  const { data: org } = useDocData(paths.org(orgId), orgSchema);
  const { data: me } = useDocData(user ? `${paths.users(orgId)}/${user.uid}` : null, userSchema);
  const { data: projects } = useQueryData(collection(db, paths.projects(orgId)), `${orgId}/projects`, projectSchema);
  const { data: zones } = useQueryData(collection(db, paths.zones(orgId)), `${orgId}/zones`, zoneSchema);
  const { data: forms } = useQueryData(collection(db, paths.taskTemplates(orgId)), `${orgId}/templates`, taskTemplateSchema);
  const { data: users } = useQueryData(collection(db, paths.users(orgId)), `${orgId}/users`, userSchema);
  const { data: former } = useQueryData(collection(db, paths.formerMembers(orgId)), `${orgId}/formerMembers`, formerMemberSchema);

  const today = localDateIn(Intl.DateTimeFormat().resolvedOptions().timeZone);
  const [projectId, setProjectId] = useState(ALL);
  const [formId, setFormId] = useState(ALL);
  const [from, setFrom] = useState(firstOfMonth(today));
  const [to, setTo] = useState(today);
  // The last result, for the choices it was found with: changing a choice hides it.
  const [found, setFound] = useState<{ key: string; reports: ExportReport[] } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [logo, setLogo] = useState<Logo | null | undefined>(undefined);

  useEffect(() => {
    let live = true;
    void loadLogo(orgId).then((l) => live && setLogo(l));
    return () => {
      live = false;
    };
  }, [orgId]);

  const allowed = useMemo(
    () => (claims ? exportProjectIds(claims, me?.projectIds ?? [], projects.map((p) => p.id)) : []),
    [claims, me, projects],
  );
  const myProjects = projects.filter((p) => allowed.includes(p.id)).sort((a, b) => a.name.localeCompare(b.name));
  const formChoices = forms.filter((f) => f.category !== 'lesson').sort((a, b) => a.name.localeCompare(b.name));
  const key = [projectId, formId, from, to].join('|');
  const reports = found?.key === key ? found.reports : null;

  if (!claims || !org) return null;
  const project = myProjects.find((p) => p.id === projectId) ?? null;
  const form = formChoices.find((f) => f.id === formId) ?? null;
  const fileName = exportFileName({ project: project?.name ?? null, form: form?.name ?? null, from, to });
  const rangeText = from === to ? dayLabel(from, dateOrder()) : `${dayLabel(from, dateOrder())} to ${dayLabel(to, dateOrder())}`;
  const about = [`${org.name}`, `Project: ${project?.name ?? 'All my projects'}`, `Form: ${form?.name ?? 'All forms'}`, `Days: ${rangeText}`, `Made ${new Date().toLocaleString()}`];
  const company = { name: org.name, logo: logo ?? null };

  const run = async (label: string, job: (progress: (t: string) => void) => Promise<void>) => {
    setBusy(label);
    setError(null);
    try {
      await job(setBusy);
    } catch (err) {
      console.error(err);
      setError('That didn’t work. Check your signal and try again.');
    } finally {
      setBusy(null);
    }
  };

  const find = () =>
    run('Finding reports…', async () => {
      const people = new Map<string, { name: string; role: Role | null }>();
      for (const f of former) people.set(f.id, { name: f.name, role: f.role });
      for (const u of users) people.set(u.id, { name: u.name, role: u.role });
      setFound({ key, reports: await loadReports(orgId, { projectIds: projectId ? [projectId] : allowed, formId: formId || null, from, to }, { projects, zones, forms, people }) });
    });

  if (!org.addOns.export) {
    return (
      <Frame onBack={onBack}>
        <div className="flex flex-col gap-3 rounded-card border-2 border-card-line bg-white p-4">
          <p className="flex items-center gap-2 font-black">
            <LockIcon size={20} /> Exporting is an add-on
          </p>
          <p className="text-muted">
            With it, your company can download every report to Excel or CSV, and PDFs with your logo: one report, or a whole month in one file.
          </p>
          {claims.role === 'admin' || claims.admin ? (
            <a className="min-h-11 self-start font-bold text-ink underline" href={`mailto:info@sitestreak.app?subject=${encodeURIComponent('Exporting add-on')}&body=${encodeURIComponent(`Company: ${org.name}\n`)}`}>
              Ask us about it
            </a>
          ) : (
            <p className="text-sm text-muted">Ask your company admin about it.</p>
          )}
        </div>
      </Frame>
    );
  }

  const invalid = !from || !to || from > to;
  return (
    <Frame onBack={onBack}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Select
          label="Project"
          value={projectId}
          onChange={setProjectId}
          options={[{ value: ALL, label: claims.role === 'admin' || claims.admin ? 'All projects' : 'All my projects' }, ...myProjects.map((p) => ({ value: p.id, label: p.name }))]}
        />
        <Select label="Form" value={formId} onChange={setFormId} options={[{ value: ALL, label: 'All forms' }, ...formChoices.map((f) => ({ value: f.id, label: f.deleted ? `${f.name} (deleted)` : f.name }))]} />
        <DateField label="From" value={from} max={to} onChange={setFrom} />
        <DateField label="To" value={to} min={from} onChange={setTo} />
      </div>
      <div className="flex flex-wrap gap-2">
        <QuickRange label="This month" onClick={() => { setFrom(firstOfMonth(today)); setTo(today); }} />
        <QuickRange label="Last month" onClick={() => { const m = lastMonth(today); setFrom(m.from); setTo(m.to); }} />
        <QuickRange label="Last 7 days" onClick={() => { setFrom(addDays(today, -6)); setTo(today); }} />
      </div>
      {allowed.length === 0 ? (
        <p className="text-muted">You’re not on any projects yet, so there’s nothing to export.</p>
      ) : (
        <Button variant="ink" disabled={invalid || busy !== null} onClick={() => void find()}>
          Find reports
        </Button>
      )}

      {busy && <p role="status" className="rounded-card bg-white px-4 py-3 font-bold">{busy}</p>}
      <ErrorNote>{error}</ErrorNote>

      {reports && (
        <section className="flex flex-col gap-3">
          <h2 className="text-lg font-black">
            {reports.length === 0 ? 'No reports for those days' : `${reports.length} report${reports.length === 1 ? '' : 's'}`}
          </h2>
          {reports.length > 0 && (
            <>
              <div className="grid gap-2 sm:grid-cols-3">
                <Button
                  variant="yellow"
                  caps={false}
                  disabled={busy !== null}
                  onClick={() => void run('Making the spreadsheet…', async (p) => (await import('./reportSheet')).saveReportsExcel(reports, fileName, about, p))}
                >
                  Excel
                </Button>
                <Button
                  variant="ghost"
                  caps={false}
                  disabled={busy !== null || !form}
                  onClick={() => void run('Making the CSV…', async (p) => (await import('./reportSheet')).saveReportsCsv(reports, fileName, p))}
                >
                  CSV
                </Button>
                <Button
                  variant="ghost"
                  caps={false}
                  disabled={busy !== null || reports.length > PDF_MAX}
                  onClick={() =>
                    void run('Making the PDF…', async (p) =>
                      (await import('./reportPdf')).saveReportsPdf(reports, company, { title: form?.name ?? 'Site reports', lines: [project?.name ?? 'All projects', rangeText] }, fileName, p),
                    )
                  }
                >
                  PDF of all
                </Button>
              </div>
              {!form && <p className="text-sm text-muted">CSV is one form at a time: pick a form for it. Excel puts each form on its own sheet.</p>}
              {reports.length > PDF_MAX && <p className="text-sm text-muted">One PDF holds up to {PDF_MAX} reports with their photos. Pick fewer days or one project or form.</p>}
              {logo === null && <p className="text-sm text-muted">PDFs show your company name at the top. {claims.role === 'admin' || claims.admin ? 'Add your logo in Settings to show it instead.' : 'Your company admin can add your logo.'}</p>}

              <ul className="flex flex-col gap-2">
                {reports.slice(0, LIST_MAX).map((r) => {
                  const review = mainReview(r.reviews);
                  return (
                    <li key={r.id} className="flex items-center justify-between gap-3 rounded-card border-2 border-card-line bg-white px-4 py-3">
                      <span className="min-w-0">
                        <span className="block truncate font-black">{r.form?.name ?? r.title}</span>
                        <span className="block text-sm text-muted">
                          {[dayLabel(r.day, dateOrder()), r.zone ?? r.project, r.author.name, review ? `${review.stars} of 3 stars` : null].filter(Boolean).join(' · ')}
                        </span>
                      </span>
                      <button
                        type="button"
                        disabled={busy !== null}
                        className="min-h-11 shrink-0 rounded-btn px-2 font-bold text-ink underline disabled:opacity-50"
                        onClick={() =>
                          void run('Making the PDF…', async (p) =>
                            (await import('./reportPdf')).saveReportPdf(r, company, safeFileName(`${r.form?.name ?? r.title} - ${r.zone ?? r.project} - ${r.day} - ${r.author.name}`), p),
                          )
                        }
                      >
                        PDF
                      </button>
                    </li>
                  );
                })}
              </ul>
              {reports.length > LIST_MAX && <p className="text-sm text-muted">Showing the first {LIST_MAX}. The files have all {reports.length}.</p>}
            </>
          )}
        </section>
      )}
    </Frame>
  );
}

function Frame({ onBack, children }: { onBack: () => void; children: ReactNode }) {
  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-3xl flex-col gap-4 px-5 pt-[max(16px,env(safe-area-inset-top))] pb-8">
      <button type="button" onClick={onBack} className="min-h-11 self-start font-bold text-muted underline">
        ← Back
      </button>
      <div>
        <h1 className="text-3xl font-black">Export reports</h1>
        <p className="font-bold text-muted">Excel, CSV, or PDFs with your logo.</p>
      </div>
      {children}
    </div>
  );
}

function QuickRange({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="min-h-11 rounded-full border-2 border-card-line bg-white px-4 text-sm font-black">
      {label}
    </button>
  );
}

/** The way in: a card that opens the Export screen (Company tab for admins, Me for managers). */
export function ExportCard({ onOpen }: { onOpen: () => void }) {
  return (
    <button type="button" onClick={onOpen} className="press flex w-full items-center gap-3 rounded-card border-2 border-card-line bg-white p-4 text-left shadow-chunky-locked">
      <span className="flex-1">
        <span className="block font-black">Export reports</span>
        <span className="block text-sm text-muted">Every report to Excel or CSV, and PDFs with your logo: one at a time or a whole month.</span>
      </span>
      <ChevronIcon className="text-muted" />
    </button>
  );
}
