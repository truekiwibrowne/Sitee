import { initializeApp } from 'firebase/app';
import { connectAuthEmulator, getAuth } from 'firebase/auth';
import { connectFirestoreEmulator, initializeFirestore } from 'firebase/firestore';
import { connectFunctionsEmulator, getFunctions } from 'firebase/functions';
import { app } from '../lib/firebase';

// The TV page's own Firebase connection, apart from the app's: its anonymous sign-in never
// touches the sign-in of someone using the app in the same browser (an admin trying /tv on
// their laptop stays signed in). No offline cache: a TV shows what's live or nothing.

const tvApp = initializeApp(app.options, 'tv');

export const tvAuth = getAuth(tvApp);
export const tvDb = initializeFirestore(tvApp, {});
export const tvFunctions = getFunctions(tvApp, 'us-central1');

if (import.meta.env.VITE_USE_EMULATORS === 'true') {
  const host = window.location.hostname;
  connectAuthEmulator(tvAuth, `http://${host}:9099`, { disableWarnings: true });
  connectFirestoreEmulator(tvDb, host, 8080);
  connectFunctionsEmulator(tvFunctions, host, 5001);
}
