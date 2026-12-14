import { useSyncExternalStore } from 'react';
import { dateLocale, dateOrderFor, type DateOrder } from '@site-streak/shared';

// The signed-in person's date format (day or month first), for every date the app writes.
// Kept here so any screen can format a date without being handed it; DateOrderSync (App.tsx)
// keeps it in step with their user doc, and this phone remembers it for opening offline.

const KEY = 'siteStreak.dateOrder';
const listeners = new Set<() => void>();

function initial(): DateOrder {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved === 'dmy' || saved === 'mdy') return saved;
  } catch {
    /* Private window: work it out from the phone. */
  }
  return dateOrderFor(null, typeof navigator === 'undefined' ? null : navigator.language);
}

let current: DateOrder = initial();

export const dateOrder = () => current;

export function setDateOrder(order: DateOrder) {
  if (order === current) return;
  current = order;
  try {
    localStorage.setItem(KEY, order);
  } catch {
    /* As above. */
  }
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Re-renders when the person changes their date format. */
export const useDateOrder = () => useSyncExternalStore(subscribe, dateOrder);

/** The locale to format dates with: en-GB (day first) or en-US (month first). */
export const locale = () => dateLocale(current);

/** A "YYYY-MM-DD" day, formatted (noon UTC, so no time zone can move it a day). */
export function formatDay(day: string, options: Intl.DateTimeFormatOptions) {
  return new Date(`${day}T12:00:00Z`).toLocaleDateString(locale(), { ...options, timeZone: 'UTC' });
}
