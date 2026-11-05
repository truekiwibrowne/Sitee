import { onDocumentWritten } from 'firebase-functions/v2/firestore';
import { logger } from 'firebase-functions';
import { FieldPath, FieldValue, getFirestore, Timestamp } from 'firebase-admin/firestore';
import {
  CHART_WEEKS,
  chartContribution,
  chartCountKey,
  chartSettingsSchema,
  isoWeekId,
  localDateIn,
  paths,
  projectSchema,
  recentWeeks,
  submissionSchema,
  zoneSchema,
  type Submission,
} from '@site-streak/shared';
import { sentAt } from './work.js';

// The admin's own dashboard charts (docs/DASHBOARD.md). Each keeps weekly counts in `stats`:
//  - when a chart is made, or its form, question, answer or project changes, the last 12 weeks
//    of that form's reports are counted once (onChartWrite);
//  - after that each new report adds to the charts for its form (addToCharts, from onSubmission).
// Weeks are ISO weeks of the day the report was sent, in its project's time zone.

type Week = { n: number; total: number; answers: Record<string, number> };


/** Counts the last CHART_WEEKS weeks of reports for one chart, from scratch. */
export async function countChart(orgId: string, chartId: string, now: Date = new Date()) {
  const db = getFirestore();
  const ref = db.doc(`${paths.dashCharts(orgId)}/${chartId}`);
  const parsed = chartSettingsSchema.safeParse((await ref.get()).data());
  if (!parsed.success) return null;
  const chart = parsed.data;

  const [projectsSnap, zonesSnap] = await Promise.all([db.collection(paths.projects(orgId)).get(), db.collection(paths.zones(orgId)).get()]);
  const timezones = new Map(projectsSnap.docs.map((d) => [d.id, projectSchema.parse(d.data()).timezone]));
  const zoneProject = new Map(zonesSnap.docs.map((d) => [d.id, zoneSchema.parse(d.data()).projectId]));
  const fallbackTz = timezones.values().next().value ?? 'UTC';
  const weeks = recentWeeks(localDateIn(fallbackTz, now), CHART_WEEKS);
  // A day's margin either side of the first week, for time zones; out-of-range weeks are dropped below.
  const since = Timestamp.fromMillis(now.getTime() - (CHART_WEEKS * 7 + 1) * 24 * 60 * 60_000);

  const subs = await db.collection(paths.submissions(orgId)).where('templateId', '==', chart.formId).where('capturedAt', '>=', since).get();
  const reports = subs.docs.flatMap((d) => {
    const s = submissionSchema.safeParse(d.data());
    return s.success ? [s.data] : [];
  });
  // Project-level reports have no zone: their task says which project.
  const noZone = [...new Set(reports.filter((s) => !s.zoneId).map((s) => s.taskId))];
  const taskProject = new Map(
    noZone.length
      ? (await db.getAll(...noZone.map((id) => db.doc(`${paths.tasks(orgId)}/${id}`)))).map((t) => [t.id, (t.get('projectId') as string | undefined) ?? null])
      : [],
  );

  const out: Record<string, Week> = {};
  let lastAt: number | null = null;
  for (const sub of reports) {
    const projectId = sub.zoneId ? (zoneProject.get(sub.zoneId) ?? null) : (taskProject.get(sub.taskId) ?? null);
    if (chart.projectId && projectId !== chart.projectId) continue;
    const add = chartContribution(chart, sub.answers[chart.fieldId]);
    if (!add) continue;
    const at = sentAt(sub);
    const week = isoWeekId(localDateIn((projectId && timezones.get(projectId)) || fallbackTz, new Date(at)));
    if (add.matches) lastAt = Math.max(lastAt ?? 0, at);
    if (!weeks.includes(week)) continue;
    const w = (out[week] ??= { n: 0, total: 0, answers: {} });
    w.n += 1;
    w.total += add.total;
    if (add.answer !== null) w.answers[add.answer] = (w.answers[add.answer] ?? 0) + 1;
  }
  await ref.update({ stats: { weeks: out, lastAt: lastAt === null ? null : Timestamp.fromMillis(lastAt), key: chartCountKey(chart) } });
  return { reports: reports.length, weeks: out };
}

/** After a report: adds it to every chart made from its form (and its project, if the chart has one). */
export async function addToCharts(orgId: string, sub: Submission, projectId: string, day: string) {
  if (!sub.templateId) return 0;
  const db = getFirestore();
  const charts = await db.collection(paths.dashCharts(orgId)).where('formId', '==', sub.templateId).get();
  let added = 0;
  for (const doc of charts.docs) {
    const chart = chartSettingsSchema.safeParse(doc.data());
    // Not counted yet: the count about to run will include this report.
    if (!chart.success || !doc.get('stats')) continue;
    if (chart.data.projectId && chart.data.projectId !== projectId) continue;
    const add = chartContribution(chart.data, sub.answers[chart.data.fieldId]);
    if (!add) continue;
    const week = isoWeekId(day);
    const at = (...parts: string[]) => new FieldPath('stats', 'weeks', week, ...parts);
    const updates: unknown[] = [at('n'), FieldValue.increment(1), at('total'), FieldValue.increment(add.total)];
    if (add.answer !== null) updates.push(at('answers', add.answer), FieldValue.increment(1));
    if (add.matches) {
      const sent = sentAt(sub);
      const last = (doc.get('stats.lastAt') as Timestamp | null | undefined)?.toMillis() ?? 0;
      if (sent > last) updates.push(new FieldPath('stats', 'lastAt'), Timestamp.fromMillis(sent));
    }
    const [first, firstValue, ...rest] = updates as [FieldPath, unknown, ...unknown[]];
    await doc.ref.update(first, firstValue, ...rest);
    added++;
  }
  return added;
}

/** A chart made, or changed in what it counts: count its last 12 weeks. */
export async function handleChartWrite(orgId: string, chartId: string, after: Record<string, unknown> | undefined) {
  if (!after) return;
  const settings = chartSettingsSchema.safeParse(after);
  if (!settings.success) return;
  const stats = after.stats as { key?: string } | undefined;
  if (stats?.key === chartCountKey(settings.data)) return; // Already counted for these settings (or this is that count landing).
  await countChart(orgId, chartId);
}

export const onChartWrite = onDocumentWritten('orgs/{orgId}/dashCharts/{chartId}', async (event) => {
  try {
    await handleChartWrite(event.params.orgId, event.params.chartId, event.data?.after.data());
  } catch (err) {
    logger.error('Counting a chart failed', { ...event.params, err });
  }
});

