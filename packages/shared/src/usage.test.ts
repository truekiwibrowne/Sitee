import { describe, expect, it } from 'vitest';
import { monthPace, peopleUsage, storageWarnings, type UsageAccount } from './usage.js';

const DAY = 86_400_000;
const end = Date.parse('2026-11-06T00:00:00Z') + DAY; // End of 6 Nov.
const acct = (over: Partial<UsageAccount>): UsageAccount => ({ createdAt: end - 100 * DAY, lastActiveAt: end - 100 * DAY, anonymous: false, orgId: 'a', demo: false, ...over });

describe('usage numbers', () => {
  it('counts people and companies seen in the last day, week and month, leaving out demo visitors and TVs', () => {
    const u = peopleUsage(
      [
        acct({ lastActiveAt: end - 2 * 3_600_000 }), // Today, company a.
        acct({ lastActiveAt: end - 3 * DAY, orgId: 'b' }), // This week, company b.
        acct({ lastActiveAt: end - 20 * DAY, orgId: 'b' }), // This month.
        acct({ lastActiveAt: end - 40 * DAY }), // Longer ago.
        acct({ lastActiveAt: end - 3_600_000, anonymous: true, orgId: 'demo-x', demo: true }), // Demo visitor.
        acct({ lastActiveAt: end - 3_600_000, anonymous: true, orgId: null }), // Office TV.
        acct({ lastActiveAt: end - 3_600_000, orgId: null, createdAt: end - 5 * 3_600_000 }), // Signed up today, no company yet.
      ],
      '2026-11-06',
    );
    expect(u).toMatchObject({ activeDay: 1, active7: 2, active30: 3, companiesDay: 1, companies7: 2, companies30: 2, people: 4, noCompany: 1, newPeople: 1 });
  });

  it('retention: of those who signed up 4 to 5 weeks ago, who was seen this week', () => {
    const u = peopleUsage(
      [
        acct({ createdAt: end - 30 * DAY, lastActiveAt: end - DAY }),
        acct({ createdAt: end - 33 * DAY, lastActiveAt: end - 10 * DAY }),
        acct({ createdAt: end - 20 * DAY, lastActiveAt: end - DAY }), // Too new for this cohort.
        acct({ createdAt: end - 40 * DAY, lastActiveAt: end - DAY }), // Too old.
      ],
      '2026-11-06',
    );
    expect([u.cohort, u.retained]).toEqual([2, 1]);
  });

  it('warns at 80% of the free storage or downloads, including downloads on track to pass it', () => {
    const GB = 1024 ** 3;
    const date = '2026-11-15'; // Halfway through November.
    expect(storageWarnings({ date, storageBytes: 3.9 * GB, downloadBytesMonth: 30 * GB })).toEqual([]);
    expect(storageWarnings({ date, storageBytes: 4.1 * GB, downloadBytesMonth: 30 * GB })[0]).toMatch(/Storage is at 4\.10 GB of the free 5\.00 GB/);
    // 45 GB by the end of the 15th is on track for 90 GB: warn now.
    expect(storageWarnings({ date, storageBytes: 1 * GB, downloadBytesMonth: 45 * GB })[0]).toMatch(/on track for 90\.0 GB/);
    expect(storageWarnings({ date, storageBytes: null, downloadBytesMonth: null })).toEqual([]);
    expect(monthPace(GB, '2026-11-01')).toBeCloseTo(30 * GB, -6); // One day in: a 30-day month.
  });
});
