import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { FieldValue, getFirestore, Timestamp } from 'firebase-admin/firestore';
import {
  answerKeySchema,
  ASSIGNS_TO,
  earlinessMultiplier,
  isoWeekId,
  lessonRetryDate,
  lessonXp,
  localDateIn,
  localMinutesIn,
  markQuiz,
  orgSchema,
  paths,
  projectSchema,
  taskSchema,
  taskTemplateSchema,
  templateBodySchema,
  userSchema,
  zonedTimeToUtc,
  type QuizResult,
  type Role,
  type TemplateBody,
} from '@site-streak/shared';
import { rerankLeague } from './league.js';
import { creditStreakDay } from './streak.js';
import { queueDashboardRefresh } from './dashboard.js';
import { awardXp, spendXp, xpEarnedOn } from './xp.js';

// Lessons are forms of type "lesson": a video and a quiz. They're saved here rather than by
// the app so the right answers can go where the people taking the quiz can't read them
// (taskTemplates/{id}/private/answerKey). The admin can make any lesson; a construction
// manager makes lessons for the roles they assign to, on their own projects, and can change
// only the ones they made.
//
// Taking one (takeLesson): marked here against the key. A pass finishes the task with XP for
// each right answer (× earliness). A fail moves it to the next day or week, opening on that
// day; straight after a fail on a free try, one retry can be bought with XP (buyLessonRetry),
// which brings it back. Fail the retry and it just moves.

type Who = { uid: string; orgId: string; role: Role };

export const answerKeyPath = (orgId: string, formId: string) => `${paths.taskTemplates(orgId)}/${formId}/private/answerKey`;

/** Checks who may make or change a lesson for these roles and projects. Returns the form's id. */
async function checkCanEdit(who: Who, formId: string | null, body: TemplateBody) {
  const db = getFirestore();
  if (who.role !== 'admin' && who.role !== 'constructionManager') {
    throw new HttpsError('permission-denied', 'Only your admin and construction managers can make lessons.');
  }
  if (formId) {
    const existing = await db.doc(`${paths.taskTemplates(who.orgId)}/${formId}`).get();
    if (existing.exists) {
      const form = taskTemplateSchema.parse(existing.data());
      if (form.category !== 'lesson') throw new HttpsError('failed-precondition', 'That form isn’t a lesson.');
      if (who.role !== 'admin' && form.createdById !== who.uid) throw new HttpsError('permission-denied', 'You can only change lessons you made.');
    }
  }
  if (who.role === 'admin') return;
  if (![body.role, ...body.alsoRoles].every((r) => ASSIGNS_TO.constructionManager.includes(r))) {
    throw new HttpsError('permission-denied', 'Make lessons for the roles you assign to: project managers and site managers.');
  }
  const me = userSchema.parse((await db.doc(`${paths.users(who.orgId)}/${who.uid}`).get()).data());
  if (body.projectIds.length === 0 || body.projectIds.some((p) => !me.projectIds.includes(p))) {
    throw new HttpsError('permission-denied', 'Pick the projects you’re on.');
  }
}

export async function saveLessonFor(who: Who, data: { formId?: unknown; body?: unknown; correct?: unknown }): Promise<{ formId: string }> {
  const db = getFirestore();
  const parsed = templateBodySchema.safeParse(data.body);
  if (!parsed.success || parsed.data.category !== 'lesson' || !parsed.data.lesson) {
    const issue = parsed.success ? null : parsed.error.issues[0];
    throw new HttpsError('invalid-argument', issue ? `${issue.path.join(' › ')}: ${issue.message}` : 'That isn’t a lesson.');
  }
  const lesson = parsed.data.lesson;
  const correct = (data.correct ?? {}) as Record<string, unknown>;
  for (const q of lesson.questions) {
    const right = correct[q.id];
    if (typeof right !== 'number' || !Number.isInteger(right) || right < 0 || right >= q.options.length) {
      throw new HttpsError('invalid-argument', `Mark the right answer to “${q.question}”.`);
    }
  }
  if (new Set(lesson.questions.map((q) => q.id)).size !== lesson.questions.length) throw new HttpsError('invalid-argument', 'Question ids must be unique.');
  const formId = typeof data.formId === 'string' && data.formId ? data.formId : null;
  // Lessons are marked by the quiz, not a reviewer, and are worth every answer right.
  const body: TemplateBody = { ...parsed.data, fields: [], reviewRule: 'none', countsForStreak: false, unlockRules: [], xp: lessonXp(lesson) };
  await checkCanEdit(who, formId, body);

  const ref = formId ? db.doc(`${paths.taskTemplates(who.orgId)}/${formId}`) : db.collection(paths.taskTemplates(who.orgId)).doc();
  const isNew = !(await ref.get()).exists;
  const batch = db.batch();
  batch.set(
    ref,
    {
      ...body,
      standardRef: body.standardRef ?? FieldValue.delete(),
      deleted: false,
      ...(isNew ? { createdAt: FieldValue.serverTimestamp(), createdById: who.uid } : {}),
    },
    { merge: true },
  );
  batch.set(db.doc(answerKeyPath(who.orgId, ref.id)), {
    correct: Object.fromEntries(lesson.questions.map((q) => [q.id, correct[q.id] as number])),
  });
  await batch.commit();
  return { formId: ref.id };
}

export const saveLesson = onCall(async (request) => {
  const token = request.auth?.token as { orgId?: string; role?: Role; admin?: boolean } | undefined;
  if (!request.auth || !token?.orgId || !token.role) throw new HttpsError('unauthenticated', 'Sign in first.');
  return saveLessonFor({ uid: request.auth.uid, orgId: token.orgId, role: token.admin === true ? 'admin' : token.role }, (request.data ?? {}) as Record<string, unknown>);
});

const clock = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

/** Where a person's lesson task is, and the project-local today. */
async function lessonContext(orgId: string, uid: string, taskId: string, now: Date) {
  const db = getFirestore();
  const taskRef = db.doc(`${paths.tasks(orgId)}/${taskId}`);
  const snap = await taskRef.get();
  if (!snap.exists) throw new HttpsError('not-found', 'That lesson is no longer on your path.');
  const task = taskSchema.parse(snap.data());
  if (task.assigneeId !== uid) throw new HttpsError('permission-denied', 'That lesson is someone else’s.');
  const templateSnap = task.templateId ? await db.doc(`${paths.taskTemplates(orgId)}/${task.templateId}`).get() : null;
  const template = templateSnap?.exists ? taskTemplateSchema.parse(templateSnap.data()) : null;
  if (!template?.lesson) throw new HttpsError('failed-precondition', 'That task isn’t a lesson.');
  const project = projectSchema.parse((await db.doc(`${paths.projects(orgId)}/${task.projectId}`).get()).data());
  return { taskRef, task, template, lesson: template.lesson, timezone: project.timezone, today: localDateIn(project.timezone, now) };
}

export type LessonTry = QuizResult & { xp: number; movedTo: string | null; canRetry: boolean; retryPrice: number };

export async function takeLessonFor(orgId: string, uid: string, taskId: string, answers: Record<string, unknown>, now: Date = new Date()): Promise<LessonTry> {
  const db = getFirestore();
  const { taskRef, task: first, lesson, timezone, today } = await lessonContext(orgId, uid, taskId, now);
  const key = answerKeySchema.parse((await db.doc(answerKeyPath(orgId, first.templateId!)).get()).data());
  const result = markQuiz(lesson, key.correct, answers);
  // Done early counts towards the day it's done (as for reports).
  const xpDate = today < first.date ? today : first.date;
  const earnedToday = await xpEarnedOn(orgId, uid, xpDate);

  const outcome = await db.runTransaction(async (tx) => {
    const [taskSnap, orgSnap, userSnap] = await Promise.all([tx.get(taskRef), tx.get(db.doc(paths.org(orgId))), tx.get(db.doc(`${paths.users(orgId)}/${uid}`))]);
    const task = taskSchema.parse(taskSnap.data());
    if (task.status !== 'open' && task.status !== 'late') throw new HttpsError('failed-precondition', 'This lesson is already done.');
    if (task.opensAt && task.opensAt.toMillis() > now.getTime()) throw new HttpsError('failed-precondition', 'This lesson opens on its day.');
    const org = orgSchema.parse(orgSnap.data());
    const user = userSchema.parse(userSnap.data());
    const lastTry = { on: today, ...result };
    const paid = task.quiz?.retryUsed ?? false;

    if (result.passed) {
      const earliness = earlinessMultiplier(task.dueAt ? Math.floor((task.dueAt.toMillis() - now.getTime()) / 60_000) : null);
      const xp = awardXp(tx, {
        orgId,
        eventId: `lesson_${taskId}`,
        userId: uid,
        tier: user.league,
        source: 'training',
        base: result.correct * lesson.xpPerCorrect,
        multiplier: earliness,
        breakdown: { earliness },
        label: task.title,
        date: xpDate,
        dailyCap: org.dailyXpCap,
        earnedToday,
        taskId,
        reviewId: null,
      });
      tx.update(taskRef, { status: 'reviewed', doneOn: today, doneAt: Timestamp.fromDate(now), quiz: { lastTry, retryFrom: null, retryUsed: paid } });
      return { xp, movedTo: null, canRetry: false, retryPrice: org.prices.lessonRetry };
    }

    // Failed: try again on the next day or week, opening on that day (no taking it early for free).
    const movedTo = lessonRetryDate(today, lesson.failMovesTo);
    const dueAt = task.dueAt ? Timestamp.fromMillis(zonedTimeToUtc(movedTo, clock(localMinutesIn(timezone, new Date(task.dueAt.toMillis()))), timezone)) : null;
    tx.update(taskRef, {
      date: movedTo,
      dueAt,
      opensAt: Timestamp.fromMillis(zonedTimeToUtc(movedTo, '00:00', timezone)),
      status: 'open',
      quiz: { lastTry, retryFrom: paid ? null : { date: task.date, dueAt: task.dueAt, opensAt: task.opensAt }, retryUsed: false },
    });
    return { xp: 0, movedTo, canRetry: !paid, retryPrice: org.prices.lessonRetry };
  });

  if (result.passed) await rerankLeague(orgId, isoWeekId(xpDate));
  // Passed, or moved off today: either way that may have been today's last task.
  await creditStreakDay(orgId, uid, today);
  if (result.passed) await queueDashboardRefresh(orgId, { canWait: false });
  return { ...result, ...outcome };
}

/** Straight after failing a free try: spend XP to bring the lesson back and try once more. */
export async function buyLessonRetryFor(orgId: string, uid: string, taskId: string, now: Date = new Date()): Promise<{ price: number }> {
  const db = getFirestore();
  const { taskRef, today } = await lessonContext(orgId, uid, taskId, now);
  const memberRef = db.doc(`${paths.leagueMembers(orgId, isoWeekId(today))}/${uid}`);
  const price = await db.runTransaction(async (tx) => {
    const [taskSnap, orgSnap, userSnap, memberSnap] = await Promise.all([
      tx.get(taskRef),
      tx.get(db.doc(paths.org(orgId))),
      tx.get(db.doc(`${paths.users(orgId)}/${uid}`)),
      tx.get(memberRef),
    ]);
    const task = taskSchema.parse(taskSnap.data());
    const quiz = task.quiz;
    if (!quiz?.retryFrom || !quiz.lastTry || quiz.lastTry.passed || quiz.lastTry.on !== today || task.status !== 'open') {
      throw new HttpsError('failed-precondition', 'There’s no retry to buy for this lesson.');
    }
    const org = orgSchema.parse(orgSnap.data());
    const user = userSchema.parse(userSnap.data());
    const cost = org.prices.lessonRetry;
    if (user.xpTotal < cost) throw new HttpsError('failed-precondition', `A retry costs ${cost} XP and you have ${user.xpTotal}.`);
    spendXp(tx, {
      orgId,
      eventId: `retry_${taskId}_${now.getTime()}`,
      userId: uid,
      price: cost,
      label: `Retry: ${task.title}`,
      date: today,
      weeklyXp: (memberSnap.get('weeklyXp') as number | undefined) ?? 0,
      taskId,
    });
    const back = quiz.retryFrom;
    tx.update(taskRef, { date: back.date, dueAt: back.dueAt, opensAt: back.opensAt, quiz: { ...quiz, retryFrom: null, retryUsed: true } });
    return cost;
  });
  await rerankLeague(orgId, isoWeekId(today));
  return { price };
}

const signedIn = (request: { auth?: { uid: string; token: Record<string, unknown> } }) => {
  const orgId = request.auth?.token.orgId as string | undefined;
  if (!request.auth || !orgId) throw new HttpsError('unauthenticated', 'Sign in first.');
  return { uid: request.auth.uid, orgId };
};

export const takeLesson = onCall(async (request) => {
  const { uid, orgId } = signedIn(request);
  const { taskId, answers } = (request.data ?? {}) as { taskId?: unknown; answers?: unknown };
  if (typeof taskId !== 'string' || !taskId || typeof answers !== 'object' || answers === null) throw new HttpsError('invalid-argument', 'Which lesson, and your answers?');
  return takeLessonFor(orgId, uid, taskId, answers as Record<string, unknown>);
});

export const buyLessonRetry = onCall(async (request) => {
  const { uid, orgId } = signedIn(request);
  const { taskId } = (request.data ?? {}) as { taskId?: unknown };
  if (typeof taskId !== 'string' || !taskId) throw new HttpsError('invalid-argument', 'Which lesson?');
  return buyLessonRetryFor(orgId, uid, taskId);
});
