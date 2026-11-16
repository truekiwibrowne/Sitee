// The country an IP address is in, from a table bundled with the functions
// (functions/data/ip-country.bin, made by scripts/ipCountryTable.ts from the public-domain
// "user-country" table of github.com/sapics/ip-location-db). Used by the deviceCountry function
// for device check-ins (docs/BACK_OF_HOUSE.md). The address is looked up in memory and never
// stored, logged or sent anywhere.
//
// No imports on purpose: the script runs this file straight from .ts.
//
// The file, little-endian: "IPC1", u16 code count, the codes (2 bytes each; code 0 is "unknown"),
// u32 IPv4 entries, u32 IPv6 entries, the IPv4 starts (u32 each), the IPv6 starts (the top 64 bits,
// u64 each), then one code index (u8) per IPv4 entry and per IPv6 entry. Each entry runs until the
// next one starts. IPv6 is looked up by its first 64 bits, which is as fine as the table goes.

export type Ip = { v: 4; n: number } | { v: 6; hi: bigint };

const V4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

function parseV4(text: string): number | null {
  const m = V4.exec(text);
  if (!m) return null;
  const parts = m.slice(1).map(Number);
  if (parts.some((p) => p > 255)) return null;
  return ((parts[0]! << 24) >>> 0) + (parts[1]! << 16) + (parts[2]! << 8) + parts[3]!;
}

/** The eight 16-bit groups of an IPv6 address, or null. */
function groupsV6(text: string): number[] | null {
  let s = text;
  // A dotted IPv4 tail, e.g. ::ffff:1.2.3.4.
  const tail = /:(\d{1,3}(?:\.\d{1,3}){3})$/.exec(s);
  if (tail) {
    const v4 = parseV4(tail[1]!);
    if (v4 === null) return null;
    s = `${s.slice(0, tail.index)}:${(v4 >>> 16).toString(16)}:${(v4 & 0xffff).toString(16)}`;
  }
  const halves = s.split('::');
  if (halves.length > 2) return null;
  const part = (h: string) => (h === '' ? [] : h.split(':'));
  const head = part(halves[0]!);
  const rest = halves.length === 2 ? part(halves[1]!) : [];
  const missing = 8 - head.length - rest.length;
  if (halves.length === 2 ? missing < 1 : missing !== 0) return null;
  const all = [...head, ...Array<string>(halves.length === 2 ? missing : 0).fill('0'), ...rest];
  if (!all.every((g) => /^[0-9a-fA-F]{1,4}$/.test(g))) return null;
  return all.map((g) => parseInt(g, 16));
}

/** An IPv4 or IPv6 address (IPv4-mapped IPv6 counts as IPv4), or null. */
export function parseIp(raw: string): Ip | null {
  const text = raw.trim().replace(/^\[|\](:\d+)?$/g, '').replace(/%.*$/, '');
  const v4 = parseV4(text);
  if (v4 !== null) return { v: 4, n: v4 };
  if (!text.includes(':')) return null;
  const g = groupsV6(text);
  if (!g) return null;
  if (g.slice(0, 5).every((x) => x === 0) && g[5] === 0xffff) return { v: 4, n: ((g[6]! << 16) >>> 0) + g[7]! };
  return { v: 6, hi: g.slice(0, 4).reduce((acc, x) => (acc << 16n) + BigInt(x), 0n) };
}

export type CountryTable = { codes: string[]; v4: { starts: Uint32Array; idx: Uint8Array }; v6: { starts: BigUint64Array; idx: Uint8Array } };

/** A range from the source table: first and last address (IPv6 by its top 64 bits) and country. */
export type Range<T> = { start: T; end: T; cc: string };

/** Turns sorted ranges into entries: one per change of country, plus "unknown" after gaps. */
function entries<T extends number | bigint>(ranges: Range<T>[], after: (end: T) => T, top: T, codeOf: (cc: string) => number) {
  const starts: T[] = [];
  const idx: number[] = [];
  let reach: T | null = null; // One past the end of the last range.
  for (const r of ranges) {
    if (reach !== null && r.start < reach) {
      // Overlaps the last one (IPv6 ranges smaller than a /64 fold together): keep the first.
      if (r.end >= reach) reach = after(r.end);
      continue;
    }
    if (reach !== null && r.start > reach && idx[idx.length - 1] !== 0) {
      starts.push(reach);
      idx.push(0);
    }
    const code = codeOf(r.cc);
    if (idx[idx.length - 1] !== code || starts.length === 0) {
      starts.push(r.start);
      idx.push(code);
    }
    reach = after(r.end);
  }
  // Nothing known past the last range.
  if (reach !== null && reach <= top && idx[idx.length - 1] !== 0) {
    starts.push(reach);
    idx.push(0);
  }
  return { starts, idx };
}

/** Packs sorted IPv4 ranges and sorted IPv6 ranges (by their top 64 bits) into the file. */
export function packTable(v4Ranges: Range<number>[], v6Ranges: Range<bigint>[]): Uint8Array {
  const codes = [''];
  const codeOf = (cc: string) => {
    const c = /^[A-Z]{2}$/.test(cc) && cc !== 'ZZ' ? cc : '';
    let i = codes.indexOf(c);
    if (i < 0) i = codes.push(c) - 1;
    if (i > 255) throw new Error('Too many countries for one byte.');
    return i;
  };
  const v4 = entries(v4Ranges, (end) => end + 1, 0xffffffff, codeOf);
  const v6 = entries(v6Ranges, (end) => end + 1n, 0xffffffffffffffffn, codeOf);

  const size = 4 + 2 + codes.length * 2 + 8 + v4.starts.length * 5 + v6.starts.length * 9;
  const out = new Uint8Array(size);
  const view = new DataView(out.buffer);
  out.set([73, 80, 67, 49], 0); // "IPC1"
  let at = 4;
  view.setUint16(at, codes.length, true);
  at += 2;
  for (const c of codes) {
    out[at++] = c ? c.charCodeAt(0) : 0;
    out[at++] = c ? c.charCodeAt(1) : 0;
  }
  view.setUint32(at, v4.starts.length, true);
  view.setUint32(at + 4, v6.starts.length, true);
  at += 8;
  for (const s of v4.starts) {
    view.setUint32(at, s, true);
    at += 4;
  }
  for (const s of v6.starts) {
    view.setBigUint64(at, s, true);
    at += 8;
  }
  out.set(v4.idx, at);
  at += v4.idx.length;
  out.set(v6.idx, at);
  return out;
}

export function readTable(file: Uint8Array): CountryTable {
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  if (String.fromCharCode(...file.subarray(0, 4)) !== 'IPC1') throw new Error('Not an IP country table.');
  let at = 4;
  const count = view.getUint16(at, true);
  at += 2;
  const codes: string[] = [];
  for (let i = 0; i < count; i++, at += 2) codes.push(file[at] ? String.fromCharCode(file[at]!, file[at + 1]!) : '');
  const n4 = view.getUint32(at, true);
  const n6 = view.getUint32(at + 4, true);
  at += 8;
  const v4 = new Uint32Array(n4);
  for (let i = 0; i < n4; i++, at += 4) v4[i] = view.getUint32(at, true);
  const v6 = new BigUint64Array(n6);
  for (let i = 0; i < n6; i++, at += 8) v6[i] = view.getBigUint64(at, true);
  const idx4 = file.slice(at, at + n4);
  const idx6 = file.slice(at + n4, at + n4 + n6);
  return { codes, v4: { starts: v4, idx: idx4 }, v6: { starts: v6, idx: idx6 } };
}

/** Index of the last start at or before key, or -1. */
function lastAtOrBefore<T extends number | bigint>(starts: ArrayLike<T>, key: T) {
  let lo = 0;
  let hi = starts.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (starts[mid]! <= key) {
      found = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return found;
}

/** The two-letter country of an address, or null (unknown, private or not an address). */
export function countryIn(table: CountryTable, address: string): string | null {
  const ip = parseIp(address);
  if (!ip) return null;
  const i = ip.v === 4 ? lastAtOrBefore(table.v4.starts, ip.n) : lastAtOrBefore(table.v6.starts, ip.hi);
  const code = i < 0 ? 0 : (ip.v === 4 ? table.v4.idx : table.v6.idx)[i]!;
  return table.codes[code] || null;
}
