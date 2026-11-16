import { describe, expect, it } from 'vitest';
import { countryIn, packTable, parseIp, readTable, type Range } from '../../functions/src/ipCountry.js';
import { callerAddress, countryForRequest } from '../../functions/src/deviceCountry.js';

// Device check-ins get their country from the IP address (functions/src/ipCountry.ts and
// deviceCountry.ts). No emulators needed.

const v4 = (a: string) => (parseIp(a) as { n: number }).n;
const v6 = (a: string) => (parseIp(a) as { hi: bigint }).hi;

describe('parseIp', () => {
  it('reads IPv4, IPv6 and IPv4-mapped IPv6', () => {
    expect(parseIp('1.2.3.4')).toEqual({ v: 4, n: 0x01020304 });
    expect(parseIp('255.255.255.255')).toEqual({ v: 4, n: 0xffffffff });
    expect(parseIp('::ffff:1.2.3.4')).toEqual({ v: 4, n: 0x01020304 });
    expect(parseIp('::ffff:102:304')).toEqual({ v: 4, n: 0x01020304 });
    expect(parseIp('2001:db8::1')).toEqual({ v: 6, hi: 0x20010db800000000n });
    expect(parseIp('2001:db8:1:2:3:4:5:6')).toEqual({ v: 6, hi: 0x20010db800010002n });
    expect(parseIp('[2001:db8::1]:443')).toEqual({ v: 6, hi: 0x20010db800000000n });
    expect(parseIp('fe80::1%en0')).toEqual({ v: 6, hi: 0xfe80000000000000n });
    expect(parseIp('::')).toEqual({ v: 6, hi: 0n });
  });

  it('turns away anything else', () => {
    for (const bad of ['', 'abc', '1.2.3', '1.2.3.256', '2001:db8::1::2', '2001:db8:1:2:3:4:5:6:7', 'g::1', '1.2.3.4.5']) expect(parseIp(bad), bad).toBeNull();
  });
});

describe('the packed table', () => {
  const r4 = (a: string, b: string, cc: string): Range<number> => ({ start: v4(a), end: v4(b), cc });
  const r6 = (a: string, b: string, cc: string): Range<bigint> => ({ start: v6(a), end: v6(b), cc });
  const table = readTable(
    packTable(
      [r4('1.0.0.0', '1.0.0.255', 'AU'), r4('1.0.1.0', '1.0.3.255', 'CN'), r4('1.0.4.0', '1.0.7.255', 'CN'), r4('1.0.16.0', '1.0.31.255', 'JP'), r4('9.0.0.0', '9.0.0.255', 'ZZ')],
      [r6('2001:200::', '2001:200:ffff:ffff:ffff:ffff:ffff:ffff', 'JP'), r6('2001:200:1::', '2001:200:1::ff', 'US'), r6('2400:cb00::', '2400:cb00:ffff:ffff:ffff:ffff:ffff:ffff', 'TH')],
    ),
  );

  it('finds the country of every range, and nothing in the gaps', () => {
    expect(countryIn(table, '0.255.255.255')).toBeNull();
    expect(countryIn(table, '1.0.0.7')).toBe('AU');
    expect(countryIn(table, '1.0.2.1')).toBe('CN');
    expect(countryIn(table, '1.0.7.255')).toBe('CN');
    expect(countryIn(table, '1.0.8.0')).toBeNull();
    expect(countryIn(table, '1.0.20.20')).toBe('JP');
    expect(countryIn(table, '1.0.32.0')).toBeNull();
    expect(countryIn(table, '9.0.0.1')).toBeNull(); // ZZ: unknown.
    expect(countryIn(table, '::ffff:1.0.0.1')).toBe('AU');
  });

  it('IPv6 by its first 64 bits; smaller ranges inside a bigger one keep the bigger one', () => {
    expect(countryIn(table, '2001:200:1::5')).toBe('JP');
    expect(countryIn(table, '2001:201::1')).toBeNull();
    expect(countryIn(table, '2400:cb00:2049::1')).toBe('TH');
    expect(countryIn(table, '2400:cb01::1')).toBeNull();
  });

  it('merges neighbouring ranges of the same country', () => {
    expect(table.v4.starts.length).toBe(5); // AU, CN, gap, JP, then gap, unknown (ZZ) and the end as one.
  });
});

describe('the bundled table', () => {
  it('knows a few well-known addresses', () => {
    const req = (ip: string) => ({ headers: { 'x-forwarded-for': `${ip}, 34.1.2.3` } });
    expect(countryForRequest(req('8.8.8.8'))).toBe('US');
    expect(countryForRequest(req('1.1.1.1'))).toBe('AU');
    expect(countryForRequest(req('2001:4860:4860::8888'))).toBe('US');
    expect(countryForRequest(req('127.0.0.1'))).toBeNull();
    expect(countryForRequest(req('10.1.2.3'))).toBeNull();
  });
});

describe('callerAddress', () => {
  it('takes the first X-Forwarded-For address, else the connection', () => {
    expect(callerAddress({ headers: { 'x-forwarded-for': ' 203.0.113.9 , 10.0.0.1' } })).toBe('203.0.113.9');
    expect(callerAddress({ headers: { 'x-forwarded-for': ['203.0.113.9, 10.0.0.1'] } })).toBe('203.0.113.9');
    expect(callerAddress({ headers: {}, ip: '127.0.0.1' })).toBe('127.0.0.1');
    expect(callerAddress({ headers: {}, socket: { remoteAddress: '::1' } })).toBe('::1');
    expect(callerAddress({ headers: {} })).toBeNull();
  });
});
