import { describe, expect, it } from 'vitest';
import { trafficQuery, webTrafficFor } from '../../functions/src/webTraffic.js';

// The back-of-house Website page's numbers (functions/src/webTraffic.ts), with a pretend
// Cloudflare. No emulators needed.

const account = 'a'.repeat(32);
const site = 'b'.repeat(32);
const now = new Date('2026-11-16T09:30:00Z');
const g = (dim: string, value: string | null, visits: number, count: number) => ({ count, sum: { visits }, dimensions: { [dim]: value } });

describe('website traffic from Cloudflare', () => {
  it('is off until the account, site and token are all set', async () => {
    expect(await webTrafficFor(7, { account: '', site, token: 't' })).toEqual({ configured: false });
    expect(await webTrafficFor(7, { account, site: 'not-hex', token: 't' })).toEqual({ configured: false });
    expect(await webTrafficFor(7, { account, site, token: '' })).toEqual({ configured: false });
  });

  it('asks for whole UTC days and fills quiet days with zeros', async () => {
    let sent: { url: string; auth: string; query: string } | null = null;
    const fetcher = (async (url: string, init: RequestInit) => {
      sent = { url, auth: (init.headers as Record<string, string>).Authorization!, query: JSON.parse(init.body as string).query };
      return new Response(
        JSON.stringify({
          data: {
            viewer: {
              accounts: [
                {
                  byDay: [g('date', '2026-11-16', 3, 5), g('date', '2026-11-12', 10, 14)],
                  pages: [g('requestPath', '/', 4, 6), g('requestPath', '/crews', 9, 12)],
                  referrers: [g('refererHost', '', 7, 9), g('refererHost', 'www.google.com', 6, 10)],
                  countries: [g('countryName', 'New Zealand', 13, 19)],
                  devices: [g('deviceType', 'mobile', 8, 11)],
                },
              ],
            },
          },
          errors: null,
        }),
        { status: 200 },
      );
    }) as unknown as typeof fetch;
    const t = await webTrafficFor(7, { account, site, token: 'secret-token', now, fetcher });
    expect(sent!.url).toBe('https://api.cloudflare.com/client/v4/graphql');
    expect(sent!.auth).toBe('Bearer secret-token');
    expect(sent!.query).toContain(`accountTag: "${account}"`);
    expect(sent!.query).toContain(`siteTag: "${site}", datetime_geq: "2026-11-10T00:00:00.000Z", datetime_lt: "2026-11-17T00:00:00.000Z"`);
    if (!t.configured) throw new Error('should be configured');
    expect([t.from, t.to]).toEqual(['2026-11-10', '2026-11-16']);
    expect(t.byDay.map((d) => d.visits)).toEqual([0, 0, 10, 0, 0, 0, 3]);
    expect(t.totals).toEqual({ visits: 13, pageViews: 19 });
    expect(t.pages.map((r) => r.label)).toEqual(['/crews', '/']);
    expect(t.referrers[0]).toEqual({ label: 'Direct or unknown', visits: 7, pageViews: 9 });
  });

  it('passes on what Cloudflare says when it refuses', async () => {
    const fetcher = (async () => new Response(JSON.stringify({ data: null, errors: [{ message: 'not authorized' }] }), { status: 200 })) as unknown as typeof fetch;
    await expect(webTrafficFor(30, { account, site, token: 't', now, fetcher })).rejects.toThrow('Cloudflare said: not authorized');
  });

  it('writes only checked ids and dates into the query', () => {
    expect(trafficQuery(account, site, 'S', 'U')).not.toMatch(/\$\w/);
  });
});
