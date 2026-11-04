import { useEffect, useState } from 'react';
import { ASSIGNS_TO, paths, userSchema, type Task } from '@site-streak/shared';
import { useDocData } from '../data/useFirestore';
import { SubmissionView } from '../history/History';
import { ReportForm } from '../report/ReportForm';
import { AssignScreen } from './AssignScreen';
import { ReviewScreen } from './ReviewScreen';
import { usePhotoUploader } from '../report/uploader';
import { BottomNav, workerTabs, type ForemanTab } from '../shell/BottomNav';
import { MeScreen } from '../shell/SimpleScreens';
import { LeagueScreen } from './LeagueScreen';
import { StreakScreen } from './StreakScreen';
import { TodayScreen } from './TodayScreen';
import { XpScreen } from './XpScreen';

/** The app for everyone who does the work (foremen up to construction managers): Today (lessons included) with
 * their tasks and reviews, Assign (everyone above foreman), League and Me, plus the report form, reviews and past reports. */
export function WorkerApp({ orgId, uid }: { orgId: string; uid: string }) {
  const [tab, setTab] = useState<ForemanTab>('today');
  const [openTask, setOpenTask] = useState<(Task & { id: string }) | null>(null);
  const [viewing, setViewing] = useState<string | null>(null);
  const [reviewing, setReviewing] = useState<(Task & { id: string }) | null>(null);
  const [progress, setProgress] = useState<'streak' | 'xp' | null>(null);
  const { data: user } = useDocData(`${paths.users(orgId)}/${uid}`, userSchema);
  usePhotoUploader();

  // Each screen opens at the top, not wherever the last one was scrolled to.
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [openTask, viewing, reviewing, progress, tab]);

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
          {tab === 'today' && <TodayScreen orgId={orgId} uid={uid} visible={!overlay} onOpenTask={setOpenTask} onViewSubmission={setViewing} onReview={setReviewing} onStreak={() => setProgress('streak')} onXp={() => setProgress('xp')} onLeague={() => setTab('league')} />}
          {tab === 'assign' && <AssignScreen orgId={orgId} uid={uid} />}
          {tab === 'league' && <LeagueScreen orgId={orgId} uid={uid} />}
          {tab === 'me' && <MeScreen onOpenSubmission={setViewing} />}
        </main>
        <BottomNav tabs={workerTabs(!!user && ASSIGNS_TO[user.role].length > 0)} active={tab} onChange={setTab} />
      </div>
      {overlay}
    </>
  );
}
