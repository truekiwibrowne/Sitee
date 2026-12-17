import { setGlobalOptions } from 'firebase-functions/v2';
import { initializeApp } from 'firebase-admin/app';

initializeApp();

// us-central1 matches the nam5 Firestore location, which Firestore triggers
// require. maxInstances keeps a runaway trigger from scaling up the bill.
setGlobalOptions({ region: 'us-central1', maxInstances: 10 });

export { cancelInvite, claimInvite, createCompany, emailInvite, inviteBulk, inviteMember, removeMember, updateMember } from './admin.js';
export { hourlyTick } from './daily.js';
export { deleteMyAccount } from './account.js';
export { sendConfirmEmail, sendPasswordReset } from './accountEmail.js';
export { openFinalBox, openLunchbox, openStreakBox } from './lunchbox.js';
export { startDemo } from './demo.js';
export { createSoloDiary } from './solo.js';
export { onReview, onSubmission } from './work.js';
export { assignBulk, assignTask, cancelSchedule } from './assign.js';
export { deleteForm, deleteProject, updateProject } from './projects.js';
export { buyLessonRetry, saveLesson, takeLesson } from './lessons.js';
export { buyStreakFreeze } from './shop.js';
export { openDashboard } from './dashboard.js';
export { onChartWrite } from './charts.js';
export { pairTv, startTvPairing, unpairTv } from './tv.js';
export { claimStaff, onTicketCreated, staffTicket } from './ops.js';
export { staffCompanies, staffCompany, staffSetAddOn } from './companies.js';
export { staffWebTraffic } from './webTraffic.js';
export { staffService } from './services.js';
export { staffCost } from './costs.js';
export { deviceCountry } from './deviceCountry.js';
export { saveEvPlan } from './earnedValue.js';
export {
  chooseProcoreCompany,
  disconnectProcore,
  importFromProcore,
  onOutboxWrite,
  procoreBudget,
  procoreCallback,
  procoreProjects,
  refreshFromProcore,
  retrySend,
  startProcoreLink,
} from './procore.js';
