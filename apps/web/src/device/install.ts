import { useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';

// Adding the website to the home screen (shell/InstallPrompt.tsx). Chrome, Edge and Samsung
// Internet on Android offer their own install box through `beforeinstallprompt`, which can fire
// before React has started, so it's caught from main.tsx and kept here. Safari and the iPhone
// browsers have no such box: people follow the steps instead.

type InstallPromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> };

let deferred: InstallPromptEvent | null = null;
let justInstalled = false;
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((l) => l());

/** Opened from the home screen (or a computer's installed copy), not in a browser tab. */
export const isInstalled = () =>
  window.matchMedia('(display-mode: standalone)').matches ||
  window.matchMedia('(display-mode: fullscreen)').matches ||
  (navigator as Navigator & { standalone?: boolean }).standalone === true;

/** Called once from main.tsx, on the website only (the store apps are already installed). */
export function listenForInstall() {
  if (Capacitor.isNativePlatform()) return;
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault(); // Ours explains first; the browser's box comes from the Install button.
    deferred = e as InstallPromptEvent;
    changed();
  });
  window.addEventListener('appinstalled', () => {
    deferred = null;
    justInstalled = true;
    changed();
  });
}

/** The browser's own install box, when it offers one; `installed` once it's been added. */
export function useInstallBox() {
  const [, bump] = useState(0);
  useEffect(() => {
    const l = () => bump((n) => n + 1);
    listeners.add(l);
    return () => void listeners.delete(l);
  }, []);
  const install = deferred
    ? async () => {
        const event = deferred!;
        deferred = null; // Each box can only be shown once.
        changed();
        await event.prompt();
        return (await event.userChoice).outcome === 'accepted';
      }
    : null;
  return { install, installed: justInstalled };
}
