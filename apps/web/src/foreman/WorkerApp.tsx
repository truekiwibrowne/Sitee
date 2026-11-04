import { useEffect, useState } from 'react';
import type { Task } from '@site-streak/shared';
import { SubmissionView } from '../history/History';
import { ReportForm } from '../report/ReportForm';
import { AssignScreen } from './AssignScreen';
import { ReviewScreen } from './ReviewScreen';
import { usePhotoUploader } from '../report/uploader';
import { BottomNav, FOREMAN_TABS, type ForemanTab } from '../shell/BottomNav';
import { ComingSoon, MeScreen } from '../shell/SimpleScreens';
import { StreakScreen } from './StreakScreen';
import { TodayScreen } from './TodayScreen';
import { XpScreen } from './XpScreen';

/** The app for everyone who does the work (foremen up to construction managers): Today (lessons included) with
 * their tasks and reviews, League and Me, plus the report form, reviews and past reports. */
export function WorkerApp({ orgId, uid }: { orgId: string; uid: string }) {
  const [tab, setTab] = useState<ForemanTab>('today');
  const [openTask, setOpenTask] = useState<(Task & { id: string }) | null>(null);
  const [viewing, setViewing] = useState<string | null>(null);
  const [reviewing, setReviewing] = useState<(Task & { id: string }) | null>(null);
  const [assigning, setAssigning] = useState(false);
  const [progress, setProgress] = useState<'streak' | 'xp' | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  usePhotoUploader();

  // Each screen opens at the top, not wherever the last one was scrolled to.
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [openTask, viewing, reviewing, assigning, progress, tab]);

  // A note like "Assigned to Grace" shows on Today for a few seconds.
  useEffect(() => {
    if (!flash) return;
    const timer = setTimeout(() => setFlash(null), 4000);
    return () => clearTimeout(timer);
  }, [flash]);

  const overlay = openTask ? (
    <ReportForm
      orgId={orgId}
      uid={uid}
      task={openTask}
      onBack={() => setOpenTask(null)}
      onSent={() => {
        setOpenTask(null);
        setTab('today');
      }}
    />
  ) : reviewing ? (
    <ReviewScreen
      orgId={orgId}
      uid={uid}
      reviewTask={reviewing}
      onBack={() => setReviewing(null)}
      onDone={() => {
        setReviewing(null);
        setTab('today');
      }}
    />
  ) : assigning ? (
    <AssignScreen
      orgId={orgId}
      uid={uid}
      onBack={() => setAssigning(false)}
      onDone={(message) => {
        setAssigning(false);
        setFlash(message);
        setTab('today');
      }}
    />
  ) : progress === 'streak' ? (
    <StreakScreen orgId={orgId} uid={uid} onBack={() => setProgress(null)} />
  ) : progress === 'xp' ? (
    <XpScreen orgId={orgId} uid={uid} onBack={() => setProgress(null)} />
  ) : viewing ? (
    <SubmissionView orgId={orgId} uid={uid} submissionId={viewing} onBack={() => setViewing(null)} />
  ) : null;

  return (
    <>
      {/* Today stays mounted under the form, so it sees the report land and celebrates. */}
      <div className={`mx-auto min-h-dvh max-w-[430px] flex-col ${overlay ? 'hidden' : 'flex'}`}>
        <main className="flex flex-1 flex-col pt-[env(safe-area-inset-top)]">
          {tab === 'today' && <TodayScreen orgId={orgId} uid={uid} visible={!overlay} onOpenTask={setOpenTask} onViewSubmission={setViewing} onReview={setReviewing} onAssign={() => setAssigning(true)} flash={flash} onStreak={() => setProgress('streak')} onXp={() => setProgress('xp')} />}
          {tab === 'league' && <ComingSoon title="League" blurb="This week’s league table is on its way." />}
          {tab === 'me' && <MeScreen onOpenSubmission={setViewing} />}
        </main>
        <BottomNav tabs={FOREMAN_TABS} active={tab} onChange={setTab} />
      </div>
      {overlay}
    </>
  );
}
