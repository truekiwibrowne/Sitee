import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Capacitor } from '@capacitor/core';
import { registerSW } from 'virtual:pwa-register';
import { App } from './App';
import { AuthProvider } from './auth/AuthProvider';
import './index.css';
import { installErrorLog } from './support/errorLog';
import { listenForInstall } from './device/install';

// Remember the last few errors, to send with a support ticket.
installErrorLog();
// The browser's own "install this app" box can come before React starts: catch it now.
listenForInstall();

// The website: installed copies check for a new version on launch, whenever they come back to
// the front, and hourly. With autoUpdate the new version takes over and the page reloads.
// Form drafts are saved locally, so a reload never loses a half-filled report.
// Not in the iPhone and Android apps: their files are already on the phone and updates come
// through the stores, so an offline cache could only keep people on an old version. Reports
// and photos still queue offline there (Firestore and the photo store, not the cache).
if (Capacitor.isNativePlatform()) {
  void navigator.serviceWorker?.getRegistrations().then((regs) => regs.forEach((r) => void r.unregister()));
} else registerSW({
  immediate: true,
  onRegisteredSW(_url, registration) {
    if (!registration) return;
    const check = () => registration.update().catch(() => undefined);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') check();
    });
    setInterval(check, 60 * 60 * 1000);
  },
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AuthProvider>
      <App />
    </AuthProvider>
  </StrictMode>,
);
