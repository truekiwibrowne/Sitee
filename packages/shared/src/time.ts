// Site-local time helpers. Due times, streak days and daily tasks all follow the
// project's own timezone, not the phone's or the server's.

function partsIn(timeZone: string, at: Date, options: Intl.DateTimeFormatOptions) {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone, ...options }).formatToParts(at);
  return (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? '';
}

/** The calendar day at `at` in `timeZone`, e.g. "2026-10-30". */
export function localDateIn(timeZone: string, at: Date = new Date()): string {
  const get = partsIn(timeZone, at, { year: 'numeric', month: '2-digit', day: '2-digit' });
  return `${get('year')}-${get('month')}-${get('day')}`;
}

/** Minutes since local midnight at `at` in `timeZone`. */
export function localMinutesIn(timeZone: string, at: Date = new Date()): number {
  const get = partsIn(timeZone, at, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  return Number(get('hour')) * 60 + Number(get('minute'));
}

/** "18:30" → 1110 */
export function minutesOf(timeOfDay: string): number {
  const [h = 0, m = 0] = timeOfDay.split(':').map(Number);
  return h * 60 + m;
}

/** "18:00" → "6 pm", "07:30" → "7:30 am" */
export function formatTimeOfDay(timeOfDay: string): string {
  const [h = 0, m = 0] = timeOfDay.split(':').map(Number);
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  return `${hour12}${m ? `:${String(m).padStart(2, '0')}` : ''} ${h < 12 ? 'am' : 'pm'}`;
}

/** ISO week of a "YYYY-MM-DD" day, e.g. "2026-W44". Weekly leagues key on this. */
export function isoWeekId(date: string): string {
  const [y = 0, m = 1, d = 1] = date.split('-').map(Number);
  const day = new Date(Date.UTC(y, m - 1, d));
  // The ISO week belongs to the year of its Thursday.
  day.setUTCDate(day.getUTCDate() + 4 - (day.getUTCDay() || 7));
  const yearStart = Date.UTC(day.getUTCFullYear(), 0, 1);
  const week = Math.ceil(((day.getTime() - yearStart) / 86_400_000 + 1) / 7);
  return `${day.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

/** The Monday an ISO week starts on: "2026-W45" → "2026-11-02". */
export function isoWeekStart(weekId: string): string {
  const [y = 0, w = 1] = weekId.split('-W').map(Number);
  // Week 1 is the one with 4 January in it.
  return addDays(weekStartOf(`${y}-01-04`), 7 * (w - 1));
}

/** A "YYYY-MM-DD" day moved by `n` days. */
export function addDays(date: string, n: number): string {
  const [y = 0, m = 1, d = 1] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** The Monday of a day's week. */
export function weekStartOf(date: string): string {
  return addDays(date, -((weekdayOf(date) + 6) % 7));
}

/** The last day of a day's month. */
export function monthEndOf(date: string): string {
  const [y = 0, m = 1] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}

/** Day of the week for a "YYYY-MM-DD" day: 0 = Sunday … 6 = Saturday. */
export function weekdayOf(date: string): number {
  const [y = 0, m = 1, d = 1] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

/**
 * Work days, Monday to Saturday, as on most of the pilot projects. "Every work day"
 * templates only create tasks (and only count for streaks) on these days.
 */
export function isWorkday(date: string): boolean {
  return weekdayOf(date) !== 0;
}

/** The instant (epoch ms) of a project-local day and time, e.g. the report's due time. */
export function zonedTimeToUtc(date: string, timeOfDay: string, timeZone: string): number {
  const [y = 0, m = 1, d = 1] = date.split('-').map(Number);
  const asIfUtc = Date.UTC(y, m - 1, d) + minutesOf(timeOfDay) * 60_000;
  // What the zone's clock reads at an instant, written as if it were UTC.
  const wallClock = (ms: number) => {
    const [wy = 0, wm = 1, wd = 1] = localDateIn(timeZone, new Date(ms)).split('-').map(Number);
    return Date.UTC(wy, wm - 1, wd) + localMinutesIn(timeZone, new Date(ms)) * 60_000;
  };
  const first = asIfUtc - (wallClock(asIfUtc) - asIfUtc);
  // A second pass corrects for a daylight-saving change between the guess and the answer.
  return asIfUtc - (wallClock(first) - first);
}

// Date format: day first (14/12/2026, "14 Dec") or month first (12/14/2026, "Dec 14"). Each
// person has their own, set from the country they sign up in and changeable on Me.
export type DateOrder = 'dmy' | 'mdy';
export const DATE_ORDERS = ['dmy', 'mdy'] as const;

/** Countries that write the month first: the US and its territories, and a few close to it. */
export const MONTH_FIRST_COUNTRIES = ['US', 'PR', 'GU', 'VI', 'AS', 'MP', 'UM', 'FM', 'MH', 'PW', 'PH'];

/** From a country (ISO code, e.g. "US"), else the phone's language (e.g. "en-US"), else day first. */
export function dateOrderFor(country: string | null | undefined, language?: string | null): DateOrder {
  const region = country || language?.split('-')[1]?.toUpperCase() || null;
  return region && MONTH_FIRST_COUNTRIES.includes(region) ? 'mdy' : 'dmy';
}

/** The locale that writes dates in this order (month names stay English). */
export function dateLocale(order: DateOrder): string {
  return order === 'mdy' ? 'en-US' : 'en-GB';
}

/** "14/12/2026" or "12/14/2026" for a "YYYY-MM-DD" day. */
export function numericDate(day: string, order: DateOrder): string {
  const [y = '', m = '', d = ''] = day.split('-');
  return order === 'mdy' ? `${m}/${d}/${y}` : `${d}/${m}/${y}`;
}
