import { useEffect, useState, type ReactNode } from 'react';
import { doc, updateDoc } from 'firebase/firestore';
import { ASSIGNS_TO, orgSchema, paths, tourSteps, userSchema, type Task, type TemplateBody } from '@site-streak/shared';
import { useAuth } from '../auth/AuthProvider';
import { db } from '../lib/firebase';
import { Tour } from '../shell/Tour';
import { useDocData } from '../data/useFirestore';
import { blankLesson, LessonEditor } from '../lessons/LessonEditor';
import { MyLessons } from '../lessons/MyLessons';
import { SupportButton } from '../support/SupportButton';
import { useUnreadReply } from '../support/useMyTickets';
import { SubmissionView } from '../history/History';
import { ExportScreen } from '../export/ExportScreen';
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
 * their tasks and reviews, Assign (everyone above foreman; construction managers also make lessons there), League and Me,
 * plus the report form, reviews and past reports. */
/** `modeSwitch`: for someone who is also company admin, the switch to the admin screens. */
export function WorkerApp({ orgId, uid, modeSwitch }: { orgId: string; uid: string; modeSwitch?: ReactNode }) {
  const [tab, setTab] = useState<ForemanTab>('today');
  const [openTask, setOpenTask] = useState<(Task & { id: string }) | null>(null);
  const [viewing, setViewing] = useState<string | null>(null);
  const [reviewing, setReviewing] = useState<(Task & { id: string }) | null>(null);
  const [progress, setProgress] = useState<'streak' | 'xp' | null>(null);
  const [lesson, setLesson] = useState<{ id: string | null; body: TemplateBody } | null>(null);
  const [exporting, setExporting] = useState(false);
  const { data: user } = useDocData(`${paths.users(orgId)}/${uid}`, userSchema);
  const unread = useUnreadReply(uid);
  const { claims } = useAuth();
  const { data: org } = useDocData(paths.org(orgId), orgSchema);
  // The first-time tour: once for someone new (no XP yet) or trying the demo; again from Me.
  const [touring, setTouring] = useState(false);
  const [tourOffered, setTourOffered] = useState(false);
  if (user && org && !tourOffered) {
    setTourOffered(true);
    if (!user.tourDone && (user.xpTotal === 0 || claims?.demo)) setTouring(true);
  }
  function endTour() {
    setTouring(false);
    // Offline-safe: Firestore queues it.
    if (!user?.tourDone) void updateDoc(doc(db, paths.users(orgId), uid), { tourDone: true }).catch(console.error);
  }
  const makesLessons = user?.role === 'constructionManager';
  usePhotoUploader();

  // Each screen opens at the top, not wherever the last one was scrolled to.
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [openTask, viewing, reviewing, progress, lesson, tab, exporting]);

  const overlay = lesson && user ? (
    <LessonEditor
      orgId={orgId}
      formId={lesson.id}
      initial={lesson.body}
      onDone={() => setLesson(null)}
    />
  ) : openTask ? (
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
  ) : exporting ? (
    <ExportScreen orgId={orgId} onBack={() => setExporting(false)} />
  ) : null;

  return (
    <>
      {/* Today stays mounted under the form, so it sees the report land and celebrates. */}
      <div className={`mx-auto min-h-dvh max-w-[430px] flex-col ${overlay ? 'hidden' : 'flex'}`}>
        {modeSwitch && <div className="px-5 pt-[max(12px,env(safe-area-inset-top))]">{modeSwitch}</div>}
        {/* The frame leaves room for the phone's cutout (or the switch does); tab screens don't again. */}
        <main className={`flex flex-1 flex-col ${modeSwitch ? '' : 'pt-[env(safe-area-inset-top)]'}`}>
          {tab === 'today' && <TodayScreen orgId={orgId} uid={uid} visible={!overlay} onOpenTask={setOpenTask} onViewSubmission={setViewing} onReview={setReviewing} onStreak={() => setProgress('streak')} onXp={() => setProgress('xp')} onLeague={() => setTab('league')} />}
          {tab === 'assign' && (
            <AssignScreen
              orgId={orgId}
              uid={uid}
              lessons={makesLessons && user ? <MyLessons orgId={orgId} uid={uid} onEdit={(id, body) => setLesson({ id, body: body ?? blankLesson('siteManager') })} /> : null}
            />
          )}
          {tab === 'league' && <LeagueScreen orgId={orgId} uid={uid} />}
          {tab === 'me' && (
            <MeScreen
              onOpenSubmission={setViewing}
              onExport={() => setExporting(true)}
              onTour={() => {
                setTab('today');
                setTouring(true);
              }}
            />
          )}
        </main>
        {!overlay && <SupportButton />}
        <BottomNav tabs={workerTabs(!!user && ASSIGNS_TO[user.role].length > 0).map((t) => (t.id === 'me' ? { ...t, dot: unread } : t))} active={tab} onChange={setTab} />
      </div>
      {overlay}
      {touring && !overlay && tab === 'today' && user && org && (
        <Tour steps={tourSteps({ firstName: user.name.split(' ')[0]!, role: user.role, solo: org.solo, admin: !!modeSwitch })} avatar={user.avatar} costume={user.costume} onDone={endTour} />
      )}
    </>
  );
}
