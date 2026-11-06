import { useEffect } from 'react';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { checkInDue, deviceFacts, paths, type UserClaims } from '@site-streak/shared';
import { db } from '../lib/firebase';
import { APP_VERSION } from './errorLog';

// Once a day, the app tells us which version it is and what it's running on (no names, no
// location beyond the device's own time zone and language). See packages/shared/src/devices.ts.

const KEY = 'siteStreak.device';
type Saved = { id: string; last: { at: number; uid: string } | null };

function load(): Saved {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Saved | null;
    if (saved?.id) return saved;
  } catch {
    /* Private window or blocked storage: a new id each time, which is fine. */
  }
  const bytes = crypto.getRandomValues(new Uint8Array(15));
  return { id: Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join(''), last: null };
}

function save(saved: Saved) {
  try {
    localStorage.setItem(KEY, JSON.stringify(saved));
  } catch {
    /* As above. */
  }
}

const installed = () => window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;

/** Checks this device in, at most once a day per person signed in on it. */
export function useDeviceCheckIn(uid: string | null, claims: UserClaims | null) {
  const orgId = claims?.orgId ?? null;
  const role = claims?.role ?? null;
  const demo = claims?.demo === true;
  useEffect(() => {
    if (!uid) return;
    const saved = load();
    if (!checkInDue(saved.last, uid, Date.now())) return;
    const facts = deviceFacts({
      userAgent: navigator.userAgent,
      language: navigator.language,
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      installed: installed(),
      appVersion: APP_VERSION,
    });
    save(saved); // Keeps the id even if the write never lands.
    setDoc(doc(db, paths.devices, saved.id), { ...facts, uid, orgId, role, demo, lastSeen: serverTimestamp() })
      .then(() => save({ id: saved.id, last: { at: Date.now(), uid } }))
      .catch(() => undefined); // Too soon (another tab) or offline for good: try again next time.
  }, [uid, orgId, role, demo]);
}
