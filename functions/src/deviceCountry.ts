import { readFileSync } from 'node:fs';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { countryIn, readTable, type CountryTable } from './ipCountry.js';

// The country for a device check-in (docs/BACK_OF_HOUSE.md, packages/shared/src/devices.ts),
// from the caller's IP address and the bundled table (functions/data/ip-country.bin). Google adds
// no country header to Cloud Run functions, so it's looked up here. The address is read from the
// request, looked up in memory and forgotten: never stored, logged or sent anywhere. The app then
// writes the country in its check-in, as before.

let table: CountryTable | null = null;

/** Loaded on the first call only, so other functions never pay for it. */
function countryTable() {
  table ??= readTable(readFileSync(new URL('../data/ip-country.bin', import.meta.url)));
  return table;
}

type Req = { headers: Record<string, string | string[] | undefined>; ip?: string; socket?: { remoteAddress?: string } };

/**
 * The caller's address: the first in X-Forwarded-For (Google's front end puts the client there),
 * else the connection's. Someone could send their own header, but all that gets them is a wrong
 * country on their own device, which they could already write themselves.
 */
export function callerAddress(req: Req): string | null {
  const forwarded = req.headers['x-forwarded-for'];
  const first = (Array.isArray(forwarded) ? forwarded[0] : forwarded)?.split(',')[0]?.trim();
  return first || req.ip || req.socket?.remoteAddress || null;
}

export function countryForRequest(req: Req, t: CountryTable = countryTable()): string | null {
  const address = callerAddress(req);
  return address ? countryIn(t, address) : null;
}

export const deviceCountry = onCall({ maxInstances: 3, memory: '256MiB' }, (request) => {
  if (!request.auth) throw new HttpsError('unauthenticated', 'Sign in first.');
  return { country: countryForRequest(request.rawRequest) };
});
