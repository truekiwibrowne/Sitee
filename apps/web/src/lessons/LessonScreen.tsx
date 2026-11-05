import { useState } from 'react';
import { httpsCallable } from 'firebase/functions';
import { paths, userSchema, videoEmbedUrl, weekdayOf, type Lesson, type Task } from '@site-streak/shared';
import { functions } from '../lib/firebase';
import { useDocData } from '../data/useFirestore';
import { messageOf } from '../admin/api';
import { tapHaptic } from '../device/haptics';
import { Character } from '../ui/Brix';
import { Button } from '../ui/Button';
import { Confetti } from '../ui/Confetti';
import { ErrorNote } from '../ui/Field';

// Taking a lesson on the path: watch the video, answer the quiz, and the server marks it
// (functions/src/lessons.ts). A fail moves the lesson on; straight after a fail on a free
// try, one retry can be bought with XP.

type Result = { passed: boolean; correct: number; total: number; wrong: string[]; xp: number; movedTo: string | null; canRetry: boolean; retryPrice: number };

const takeLesson = httpsCallable<{ taskId: string; answers: Record<string, number> }, Result>(functions, 'takeLesson');
const buyLessonRetry = httpsCallable<{ taskId: string }, { price: number }>(functions, 'buyLessonRetry');

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** "tomorrow" or "next Wednesday". */
function whenNext(movedTo: string, lesson: Lesson) {
  return lesson.failMovesTo === 'nextDay' ? 'tomorrow' : `next ${DAY_NAMES[weekdayOf(movedTo)]}`;
}

export function LessonScreen({ orgId, uid, task, lesson, onBack, onDone }: { orgId: string; uid: string; task: Task & { id: string }; lesson: Lesson; onBack: () => void; onDone: () => void }) {
  const { data: user } = useDocData(`${paths.users(orgId)}/${uid}`, userSchema);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [result, setResult] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const embed = videoEmbedUrl(lesson.videoUrl);
  const toPass = Math.ceil(lesson.passMark * lesson.questions.length - 1e-9);
  const allAnswered = lesson.questions.every((q) => answers[q.id] !== undefined);
  // After a fail, the questions to look at again stay marked while they retry.
  const wrong = new Set(result?.wrong ?? []);

  async function check() {
    setBusy(true);
    setError(null);
    try {
      const { data } = await takeLesson({ taskId: task.id, answers });
      tapHaptic();
      setResult(data);
      window.scrollTo(0, 0);
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  async function retry() {
    setBusy(true);
    setError(null);
    try {
      await buyLessonRetry({ taskId: task.id });
      setResult((r) => (r ? { ...r, canRetry: false, movedTo: null } : r));
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  const retrying = result && !result.passed && !result.movedTo;

  if (result && !retrying) {
    const avatar = user?.avatar ?? 'brix';
    return (
      <div className="mx-auto flex min-h-dvh max-w-[430px] flex-col items-center gap-4 px-5 pt-[max(24px,env(safe-area-inset-top))] pb-8 text-center">
        {result.passed && <Confetti />}
        <Character id={avatar} costume={user?.costume ?? null} mood={result.passed ? 'cheer' : 'worried'} size={110} />
        <h1 className="text-3xl font-black">{result.passed ? 'Passed!' : 'Not this time'}</h1>
        <p className="text-lg font-bold">
          {result.correct} of {result.total} right{result.passed ? '.' : `. You need ${toPass} to pass.`}
        </p>
        {result.passed && (
          <p className="rounded-full bg-teal px-4 py-1.5 text-lg font-black text-white shadow-[0_3px_0_var(--color-teal-shadow)]">+{result.xp} XP</p>
        )}
        {!result.passed && (
          <>
            <p className="text-[15px]">
              Look again at {result.wrong.length === 1 ? 'question' : 'questions'}{' '}
              {result.wrong.map((id) => lesson.questions.findIndex((q) => q.id === id) + 1).join(', ').replace(/, (\d+)$/, ' and $1')}.
            </p>
            {result.canRetry ? (
              <div className="flex w-full flex-col gap-2 rounded-card border-2 border-yellow-shadow bg-white p-4">
                <p className="font-black">Try again now for {result.retryPrice} XP?</p>
                <p className="text-sm text-muted">It comes off your XP and this week’s leaderboard. Or leave it: it moves to {whenNext(result.movedTo!, lesson)}.</p>
                {user && user.xpTotal < result.retryPrice && <p className="text-sm font-bold text-coral-shadow">You have {user.xpTotal} XP, not enough for a retry.</p>}
                <Button disabled={busy || !user || user.xpTotal < result.retryPrice} onClick={() => void retry()}>
                  {busy ? 'Buying…' : `Retry now · ${result.retryPrice} XP`}
                </Button>
              </div>
            ) : (
              <p className="text-[15px]">It’s moved to {whenNext(result.movedTo!, lesson)}. Watch the video again before then.</p>
            )}
          </>
        )}
        <ErrorNote>{error}</ErrorNote>
        <Button variant={result.passed ? 'yellow' : 'ghost'} className="w-full" onClick={onDone}>
          {result.passed || !result.canRetry ? 'Back to today' : `Try again ${whenNext(result.movedTo!, lesson)}`}
        </Button>
      </div>
    );
  }

  return (
    <div className="mx-auto flex min-h-dvh max-w-[430px] flex-col gap-4 px-5 pt-[max(16px,env(safe-area-inset-top))] pb-8">
      <button type="button" onClick={onBack} className="min-h-11 self-start font-bold text-muted underline">
        ← Today
      </button>
      <div>
        <h1 className="text-3xl font-black">{task.title}</h1>
        <p className="font-bold text-muted">
          Lesson · {toPass} of {lesson.questions.length} right to pass · up to {task.xp} XP
        </p>
      </div>
      {retrying && <p className="rounded-card border-2 border-yellow-shadow bg-white p-3 text-[15px] font-bold">Retry bought. Fix the questions marked in red and check again.</p>}
      {embed && (
        <iframe src={embed} title={`${task.title} video`} className="aspect-video w-full rounded-card border-2 border-card-line bg-ink" allow="encrypted-media; picture-in-picture; fullscreen" allowFullScreen />
      )}
      <p className="text-[15px]">Watch the video, then answer the questions.</p>

      <ol className="flex flex-col gap-3">
        {lesson.questions.map((q, n) => (
          <li key={q.id}>
            <fieldset className={`flex flex-col gap-2 rounded-card border-2 bg-white p-4 ${wrong.has(q.id) ? 'border-coral' : 'border-card-line'}`}>
              <legend className="sr-only">Question {n + 1}</legend>
              <p className="font-black">
                {n + 1}. {q.question}
              </p>
              {q.options.map((o, i) => {
                const on = answers[q.id] === i;
                return (
                  <label
                    key={i}
                    className={`flex min-h-12 cursor-pointer items-center gap-3 rounded-btn border-2 px-3 py-2 font-bold ${on ? 'border-ink bg-yellow/30' : 'border-card-line bg-cream'}`}
                  >
                    <input type="radio" name={q.id} checked={on} onChange={() => setAnswers((a) => ({ ...a, [q.id]: i }))} className="size-5 shrink-0 accent-ink" />
                    {o}
                  </label>
                );
              })}
            </fieldset>
          </li>
        ))}
      </ol>

      <ErrorNote>{error}</ErrorNote>
      <Button variant="ink" className="w-full" disabled={busy || !allAnswered} onClick={() => void check()}>
        {busy ? 'Checking…' : allAnswered ? 'Check my answers' : 'Answer every question'}
      </Button>
    </div>
  );
}
