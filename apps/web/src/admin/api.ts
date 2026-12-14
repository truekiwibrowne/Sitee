import { httpsCallable } from 'firebase/functions';
import type { InviteRow, Role, WorkRole } from '@site-streak/shared';
import { auth, functions } from '../lib/firebase';

// The company and people functions (functions/src/admin.ts). Their error messages are
// written for people, so they're shown as they are.

type Places = { projectIds: string[]; zoneIds: string[] };

export const createCompany = httpsCallable<{ companyName: string; yourName: string }, { orgId: string }>(functions, 'createCompany');
export const createSoloDiary = httpsCallable<{ firstName: string; role: WorkRole; timeZone: string; over16: boolean }, { orgId: string }>(functions, 'createSoloDiary');
export const claimInvite = httpsCallable<void, { orgId: string; already: boolean }>(functions, 'claimInvite');
export type EmailStatus = 'sent' | 'failed' | 'skipped';
export const inviteMember = httpsCallable<{ email: string; name: string; role: Role } & Places, { email: string; emailed: EmailStatus }>(functions, 'inviteMember');
export const emailInvite = httpsCallable<{ email: string }, { email: string; emailed: EmailStatus }>(functions, 'emailInvite');
export const cancelInvite = httpsCallable<{ email: string }, { email: string }>(functions, 'cancelInvite');
export const updateMember = httpsCallable<{ uid: string; role: Role; admin?: boolean } & Places, { uid: string }>(functions, 'updateMember');
export const removeMember = httpsCallable<{ uid: string }, { uid: string }>(functions, 'removeMember');
export const updateProject = httpsCallable<
  { projectId: string; name: string; address: string; timezone: string; lunchTime: string; knockOffTime: string },
  { moved: number }
>(functions, 'updateProject');
export const deleteProject = httpsCallable<{ projectId: string }, { tasksRemoved: number; zonesRemoved: number }>(functions, 'deleteProject');
export const deleteForm = httpsCallable<{ formId: string }, { tasksRemoved: number }>(functions, 'deleteForm');

/** The function's own message, or a fallback when there's no signal. */
export function messageOf(err: unknown): string {
  const e = err as { code?: string; message?: string };
  if (e.code === 'functions/unavailable' || e.code === 'functions/internal') return 'No signal, or the server is busy. Try again in a moment.';
  // The SDK adds the HTTP status, e.g. "… [400]"; people don't need it.
  return e.message?.replace(/ \[\d{3}\]$/, '') || 'Something went wrong. Please try again.';
}

/** Picks up new role claims straight after a function changed them. */
export const refreshClaims = () => auth.currentUser?.getIdToken(true);

// Procore (functions/src/procore.ts; docs/INTEGRATIONS.md).
export const startProcoreLink = httpsCallable<void, { url: string }>(functions, 'startProcoreLink');
export const chooseProcoreCompany = httpsCallable<{ companyId: number }, { companyName: string }>(functions, 'chooseProcoreCompany');
export const procoreProjects = httpsCallable<void, { projects: { id: number; name: string }[] }>(functions, 'procoreProjects');
export const disconnectProcore = httpsCallable<void, { ok: true }>(functions, 'disconnectProcore');
export const retrySend = httpsCallable<{ jobId: string }, void>(functions, 'retrySend');

/** Invite many people at once from the People sheet (functions/src/admin.ts). */
export const inviteBulk = httpsCallable<{ rows: InviteRow[] }, { problems: string[]; invited: number; emailed?: number }>(functions, 'inviteBulk');
export const importFromProcore = httpsCallable<{ procoreProjectIds: number[] }, { imported: number; checkTimeZone: string[] }>(functions, 'importFromProcore');
export const refreshFromProcore = httpsCallable<void, { projects: number; projectsRenamed: number; zonesAdded: number; zonesRenamed: number; missing: string[] }>(
  functions,
  'refreshFromProcore',
);
