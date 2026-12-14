import { useEffect } from 'react';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { checkInDue, deviceFacts, paths, type UserClaims } from '@site-streak/shared';
import { db, functions } from '../lib/firebase';
import { APP_VERSION } from './errorLog';

// Once a day, the app tells us which version it is and what it's running on (no names, no
// location beyond the device's time zone and the country of its IP address, which the
// deviceCountry function looks up and doesn't keep). See packages/shared/src/devices.ts.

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

/** The country of this connection's IP address, or null (offline, or unknown). */
export async function ipCountry(): Promise<string | null> {
  try {
    return (await httpsCallable<void, { country: string | null }>(functions, 'deviceCountry')()).data.country;
  } catch {
    return null;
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
    save(saved); // Keeps the id even if the write never lands.
    void ipCountry()
      .then((country) => {
        const facts = deviceFacts({
          userAgent: navigator.userAgent,
          language: navigator.language,
          timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
          installed: installed(),
          appVersion: APP_VERSION,
          country,
        });
        return setDoc(doc(db, paths.devices, saved.id), { ...facts, uid, orgId, role, demo, lastSeen: serverTimestamp() });
      })
      .then(() => save({ id: saved.id, last: { at: Date.now(), uid } }))
      .catch(() => undefined); // Too soon (another tab) or offline for good: try again next time.
  }, [uid, orgId, role, demo]);
}
