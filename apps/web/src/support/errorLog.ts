import { SUPPORT_ERROR_LENGTH, SUPPORT_ERRORS_MAX } from '@site-streak/shared';

// The last few errors the app hit, kept in memory only, to send with a support ticket.

declare const __APP_VERSION__: string;
/** Which build this is, e.g. "b08f042 · 2026-11-05" (set in vite.config.ts). */
export const APP_VERSION = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : 'dev';

const recent: string[] = [];

function remember(text: string) {
  recent.push(`${new Date().toISOString().slice(11, 19)} ${text}`.slice(0, SUPPORT_ERROR_LENGTH));
  if (recent.length > SUPPORT_ERRORS_MAX) recent.shift();
}

/** Starts listening for errors the app didn't handle. Call once at start-up. */
export function installErrorLog() {
  window.addEventListener('error', (e) => remember(e.message || String(e.error)));
  window.addEventListener('unhandledrejection', (e) => remember(e.reason instanceof Error ? e.reason.message : String(e.reason)));
}

export const recentErrors = () => [...recent];
