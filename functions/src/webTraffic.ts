import { defineSecret } from 'firebase-functions/params';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { WEB_TRAFFIC_RANGES, type WebTraffic, type WebTrafficRange, type WebTrafficRow } from '@site-streak/shared';

// The back-of-house Website page: visits to sitestreak.app from Cloudflare Web Analytics
// (docs/BACK_OF_HOUSE.md). One call to Cloudflare's GraphQL API each time the page opens or the
// range changes; nothing is stored and nothing is scheduled.
//
// Switched on by two settings in functions/.env.<project> (not secret):
// - CLOUDFLARE_ACCOUNT_ID: the Cloudflare account (32 hex characters).
// - CLOUDFLARE_SITE_TAG: the Web Analytics site (32 hex characters, from the site's settings).
// and the CLOUDFLARE_ANALYTICS_TOKEN secret: an API token with only "Account Analytics: Read"
// (`firebase functions:secrets:set CLOUDFLARE_ANALYTICS_TOKEN`). The secret is only declared
// once both settings are there, so the functions deploy without it until then.

const HEX32 = /^[a-f0-9]{32}$/;
const configured = () => HEX32.test(process.env.CLOUDFLARE_ACCOUNT_ID ?? '') && HEX32.test(process.env.CLOUDFLARE_SITE_TAG ?? '');
export const cloudflareToken = configured() ? defineSecret('CLOUDFLARE_ANALYTICS_TOKEN') : null;

type Group = { count?: number; sum?: { visits?: number }; dimensions?: Record<string, string | null> };
type Answer = { data?: { viewer?: { accounts?: Record<string, Group[] | undefined>[] } } | null; errors?: { message: string }[] | null };

const dayOf = (d: Date) => d.toISOString().slice(0, 10);

/** The GraphQL query. Every value in it is ours (checked hex ids and dates), so it's written inline. */
export function trafficQuery(account: string, site: string, since: string, until: string) {
  const filter = `{ siteTag: "${site}", datetime_geq: "${since}", datetime_lt: "${until}" }`;
  const group = (name: string, limit: number, dimension: string) =>
    `${name}: rumPageloadEventsAdaptiveGroups(limit: ${limit}, filter: ${filter}, orderBy: [count_DESC]) { count sum { visits } dimensions { ${dimension} } }`;
  return `{ viewer { accounts(filter: { accountTag: "${account}" }) {
    ${group('byDay', 100, 'date')}
    ${group('pages', 15, 'requestPath')}
    ${group('referrers', 15, 'refererHost')}
    ${group('countries', 15, 'countryName')}
    ${group('devices', 10, 'deviceType')}
  } } }`;
}

const rows = (groups: Group[] | undefined, dimension: string, blank: string): WebTrafficRow[] =>
  (groups ?? [])
    .map((g) => ({ label: g.dimensions?.[dimension] || blank, visits: g.sum?.visits ?? 0, pageViews: g.count ?? 0 }))
    .sort((a, b) => b.visits - a.visits || b.pageViews - a.pageViews);

export async function webTrafficFor(
  days: WebTrafficRange,
  opts: { account?: string; site?: string; token?: string; now?: Date; fetcher?: typeof fetch } = {},
): Promise<WebTraffic> {
  const account = opts.account ?? process.env.CLOUDFLARE_ACCOUNT_ID ?? '';
  const site = opts.site ?? process.env.CLOUDFLARE_SITE_TAG ?? '';
  const token = opts.token ?? process.env.CLOUDFLARE_ANALYTICS_TOKEN ?? '';
  if (!HEX32.test(account) || !HEX32.test(site) || !token) return { configured: false };

  // Whole UTC days: today and the days before it.
  const now = opts.now ?? new Date();
  const until = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1));
  const since = new Date(until.getTime() - days * 86_400_000);

  const res = await (opts.fetcher ?? fetch)('https://api.cloudflare.com/client/v4/graphql', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: trafficQuery(account, site, since.toISOString(), until.toISOString()) }),
  });
  const answer = (await res.json().catch(() => ({}))) as Answer;
  if (!res.ok || answer.errors?.length) {
    throw new HttpsError('unavailable', `Cloudflare said: ${answer.errors?.map((e) => e.message).join('; ') || res.status}`.slice(0, 400));
  }
  const a = answer.data?.viewer?.accounts?.[0] ?? {};

  const perDay = new Map(rows(a.byDay, 'date', '').map((r) => [r.label, r]));
  const byDay = Array.from({ length: days }, (_, i) => {
    const date = dayOf(new Date(since.getTime() + i * 86_400_000));
    const r = perDay.get(date);
    return { date, visits: r?.visits ?? 0, pageViews: r?.pageViews ?? 0 };
  });
  return {
    configured: true,
    days,
    from: dayOf(since),
    to: dayOf(new Date(until.getTime() - 1)),
    totals: { visits: byDay.reduce((n, d) => n + d.visits, 0), pageViews: byDay.reduce((n, d) => n + d.pageViews, 0) },
    byDay,
    pages: rows(a.pages, 'requestPath', '/'),
    referrers: rows(a.referrers, 'refererHost', 'Direct or unknown'),
    countries: rows(a.countries, 'countryName', 'Unknown'),
    devices: rows(a.devices, 'deviceType', 'Unknown'),
  };
}

export const staffWebTraffic = onCall(cloudflareToken ? { secrets: [cloudflareToken] } : {}, async (request) => {
  if (request.auth?.token.staff !== true) throw new HttpsError('permission-denied', 'Staff only.');
  const days = (request.data as { days?: unknown } | null)?.days;
  if (!WEB_TRAFFIC_RANGES.includes(days as WebTrafficRange)) throw new HttpsError('invalid-argument', 'Pick 7 or 30 days.');
  return webTrafficFor(days as WebTrafficRange);
});
