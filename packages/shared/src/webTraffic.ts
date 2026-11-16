// Visits to the website (sitestreak.app), from Cloudflare Web Analytics, for the back-of-house
// Website page. Asked for live by the staffWebTraffic Cloud Function each time the page opens:
// nothing is stored in Firestore. Cloudflare's counting is cookie-free and keeps no IP addresses.

/** The ranges the page offers, in days, ending today (UTC). */
export const WEB_TRAFFIC_RANGES = [7, 30] as const;
export type WebTrafficRange = (typeof WEB_TRAFFIC_RANGES)[number];

/** visits: someone arriving from another site or typing the address; pageViews: every page loaded. */
export type WebTrafficRow = { label: string; visits: number; pageViews: number };

export type WebTraffic =
  | { configured: false }
  | {
      configured: true;
      days: WebTrafficRange;
      /** e.g. "2026-11-10". */
      from: string;
      to: string;
      totals: { visits: number; pageViews: number };
      /** Every day in the range, oldest first, with zeros on quiet days. */
      byDay: { date: string; visits: number; pageViews: number }[];
      pages: WebTrafficRow[];
      referrers: WebTrafficRow[];
      countries: WebTrafficRow[];
      devices: WebTrafficRow[];
    };
