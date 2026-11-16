// Makes functions/data/ip-country.bin, the IP-to-country table the deviceCountry function uses
// (functions/src/ipCountry.ts, docs/BACK_OF_HOUSE.md).
//
//   node scripts/ipCountryTable.ts
//
// Source: the "user-country" table of github.com/sapics/ip-location-db, public domain (PDDL v1.0,
// no attribution needed), built daily from RIR delegation stats, BGP routes and network operators'
// geofeeds. Run it now and then (every few months is plenty) and deploy the functions.
// The downloads are only read as text into a fresh temporary folder, never run.

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { packTable, parseIp, readTable, countryIn, type Range } from '../functions/src/ipCountry.ts';

const BASE = 'https://raw.githubusercontent.com/sapics/ip-location-db/main/user-country';
const OUT = new URL('../functions/data/', import.meta.url);

async function download(name: string, dir: string) {
  const res = await fetch(`${BASE}/${name}`);
  if (!res.ok) throw new Error(`${name}: ${res.status} ${res.statusText}`);
  const text = await res.text();
  writeFileSync(join(dir, name), text); // Kept only while the script runs.
  console.log(`${name}: ${(text.length / 1e6).toFixed(1)} MB`);
  return text;
}

function ranges<T extends number | bigint>(csv: string, key: (address: string) => T | null): Range<T>[] {
  const out: Range<T>[] = [];
  for (const line of csv.split('\n')) {
    const [a, b, cc] = line.trim().split(',');
    if (!a || !b || !cc) continue;
    const start = key(a);
    const end = key(b);
    if (start === null || end === null || end < start) throw new Error(`Bad line: ${line}`);
    out.push({ start, end, cc: cc.toUpperCase() });
  }
  return out.sort((x, y) => (x.start < y.start ? -1 : x.start > y.start ? 1 : 0));
}

const dir = mkdtempSync(join(tmpdir(), 'ip-country-'));
try {
  const v4 = ranges(await download('user-country-ipv4.csv', dir), (a) => {
    const ip = parseIp(a);
    return ip?.v === 4 ? ip.n : null;
  });
  const v6 = ranges(await download('user-country-ipv6.csv', dir), (a) => {
    const ip = parseIp(a);
    return ip?.v === 6 ? ip.hi : null;
  });
  const file = packTable(v4, v6);
  const table = readTable(file);

  // A few well-known addresses, as a sanity check before writing.
  const checks: [string, string][] = [
    ['8.8.8.8', 'US'],
    ['1.1.1.1', 'AU'],
    ['2001:4860:4860::8888', 'US'],
  ];
  for (const [ip, want] of checks) {
    const got = countryIn(table, ip);
    console.log(`${ip} → ${got ?? 'unknown'}${got === want ? '' : ` (expected ${want})`}`);
  }

  writeFileSync(new URL('ip-country.bin', OUT), file);
  const day = new Date().toISOString().slice(0, 10);
  writeFileSync(
    new URL('ip-country.md', OUT),
    `# ip-country.bin\n\nThe IP-to-country table for the deviceCountry function (functions/src/ipCountry.ts).\n\n` +
      `- Made by \`node scripts/ipCountryTable.ts\` on ${day}.\n` +
      `- From the "user-country" table of https://github.com/sapics/ip-location-db, published under the Public Domain Dedication and License v1.0 (PDDL): free to use, no attribution needed.\n` +
      `- ${table.v4.starts.length.toLocaleString('en')} IPv4 and ${table.v6.starts.length.toLocaleString('en')} IPv6 entries, ${table.codes.length - 1} countries, ${(file.length / 1e6).toFixed(1)} MB.\n`,
  );
  console.log(`Wrote functions/data/ip-country.bin: ${(file.length / 1e6).toFixed(1)} MB, ${table.v4.starts.length} IPv4 + ${table.v6.starts.length} IPv6 entries.`);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
