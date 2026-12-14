import { describe, expect, it } from 'vitest';
import { buildEvSnapshot, daysBetween, evDashboardEntry, evMissingNotes, evStatus, forecastFinish, plannedCurve, evPlanFromSheet, mergeProcoreBudget, needsDates, evPlanInputSchema, plannedShare, plannedValue, planSpan, sheetDate, sheetMoney, totalBudget, withPackageIds } from './earnedValue.js';

const pkg = (over = {}) => ({ id: 'p1', code: '1.1', name: 'Foundations', budget: 1000, start: '2026-11-01', finish: '2026-11-10', zoneId: null, procoreCostCodeId: null as number | null, ...over });

describe('earned value plan', () => {
  it('spreads each package’s work evenly over its days, start and finish included', () => {
    expect(plannedShare(pkg(), '2026-10-31')).toBe(0);
    expect(plannedShare(pkg(), '2026-11-01')).toBeCloseTo(0.1);
    expect(plannedShare(pkg(), '2026-11-05')).toBeCloseTo(0.5);
    expect(plannedShare(pkg(), '2026-11-10')).toBe(1);
    expect(plannedShare(pkg(), '2027-01-01')).toBe(1);
    expect(plannedShare(pkg({ start: '2026-11-03', finish: '2026-11-03' }), '2026-11-03')).toBe(1); // A one-day package.
  });

  it('adds up planned value, budget and the plan’s span', () => {
    const plan = [pkg(), pkg({ id: 'p2', code: '1.2', budget: 3000, start: '2026-11-06', finish: '2026-11-15' })];
    expect(totalBudget(plan)).toBe(4000);
    expect(plannedValue(plan, '2026-11-05')).toBeCloseTo(500);
    expect(plannedValue(plan, '2026-11-10')).toBeCloseTo(1000 + 1500);
    expect(planSpan(plan)).toEqual({ start: '2026-11-01', finish: '2026-11-15' });
    expect(planSpan([])).toBeNull();
  });

  it('checks a plan: codes unique (any case), finish not before start, budget above 0', () => {
    const ok = { projectId: 'riverside', currency: 'UGX', packages: [pkg(), pkg({ id: 'p2', code: '1.2' })] };
    expect(evPlanInputSchema.safeParse(ok).success).toBe(true);
    expect(evPlanInputSchema.safeParse({ ...ok, packages: [pkg(), pkg({ id: 'p2', code: '1.1' })] }).success).toBe(false);
    expect(evPlanInputSchema.safeParse({ ...ok, packages: [pkg({ finish: '2026-10-01' })] }).success).toBe(false);
    expect(evPlanInputSchema.safeParse({ ...ok, packages: [pkg({ budget: 0 })] }).success).toBe(false);
    expect(evPlanInputSchema.safeParse({ ...ok, currency: 'shillings' }).success).toBe(false);
  });

  it('reads dates and money the way people type them', () => {
    expect(sheetDate('2026-11-30')).toBe('2026-11-30');
    expect(sheetDate('30/11/2026')).toBe('2026-11-30');
    expect(sheetDate('1.2.2027')).toBe('2027-02-01');
    expect(sheetDate('31/02/2027')).toBeNull();
    expect(sheetDate('next week')).toBeNull();
    // Month first for people who write dates that way.
    expect(sheetDate('11/30/2026', 'mdy')).toBe('2026-11-30');
    expect(sheetDate('2/1/2027', 'mdy')).toBe('2027-02-01');
    expect(sheetDate('30/11/2026', 'mdy')).toBeNull();
    expect(sheetDate('2026-11-30', 'mdy')).toBe('2026-11-30');
    expect(sheetMoney('1,250,000')).toBe(1250000);
    expect(sheetMoney('UGX 1 250 000')).toBe(1250000);
    expect(sheetMoney('99.5')).toBe(99.5);
    expect(sheetMoney('lots')).toBeNull();
  });

  it('reads the Plan sheet, skipping empty rows, and lists every problem with its row', () => {
    const zones = [{ id: 'zone-a', name: 'Block A' }];
    const good = evPlanFromSheet(
      [
        ['1.1', 'Foundations', '12,000,000', '2026-11-01', '30/11/2026', 'block a'],
        ['', '', '', '', '', ''],
        ['1.2', 'Frame', '30000000', '2026-12-01', '2027-02-28', ''],
      ],
      zones,
    );
    expect(good.problems).toEqual([]);
    expect(good.packages.map((p) => [p.line, p.code, p.budget, p.finish, p.zoneId])).toEqual([
      [2, '1.1', 12000000, '2026-11-30', 'zone-a'],
      [4, '1.2', 30000000, '2027-02-28', null],
    ]);
    const bad = evPlanFromSheet([['1.1', '', 'free', 'soon', '2026-01-01', 'Roof'], ['1.1', 'Again', '5', '2026-02-01', '2026-01-01', '']], zones);
    expect(bad.problems).toEqual([
      'Row 2: name the work package (up to 80 characters).',
      'Row 2: the budget should be a number above 0.',
      'Row 2: the planned start should be a date, like 2026-11-30 or 30/11/2026.',
      'Row 2: there’s no zone called “Roof” on this project.',
      'Row 3: the code 1.1 is used twice.',
      'Row 3: it finishes before it starts.',
    ]);
    expect(evPlanFromSheet([], zones).problems).toEqual(['The Plan sheet is empty. Add one work package per row.']);
  });

  it('keeps a package’s id when a re-upload has the same code, so its progress stays with it', () => {
    let n = 0;
    const rows = [pkg({ code: '1.1', name: 'Foundations (revised)' }), pkg({ code: '9.9' })].map((p) => ({ code: p.code, name: p.name, budget: p.budget, start: p.start, finish: p.finish, zoneId: p.zoneId }));
    expect(withPackageIds(rows, [pkg({ id: 'keep-me', code: '1.1' })], () => `new-${++n}`).map((p) => [p.id, p.name])).toEqual([
      ['keep-me', 'Foundations (revised)'],
      ['new-1', 'Foundations'],
    ]);
    // A re-upload keeps the package's link to its Procore cost code.
    expect(withPackageIds(rows, [pkg({ id: 'keep-me', code: '1.1', procoreCostCodeId: 77 })], () => 'x')[0]!.procoreCostCodeId).toBe(77);
  });

  it('brings in Procore’s budget: updates linked packages, adds new cost codes, removes nothing', () => {
    let n = 0;
    const newId = () => `new-${++n}`;
    const current = [
      pkg({ id: 'a', code: '03-300', name: 'Concrete (our name)', budget: 1000, zoneId: 'zone-a' }),
      pkg({ id: 'b', code: '9.9', name: 'Our own extra' }),
      pkg({ id: 'c', code: '05-100', name: 'Steel', procoreCostCodeId: 5 }),
    ];
    const incoming = [
      { costCodeId: 3, code: '03-300', name: 'Cast-in-place concrete', budget: 1500, start: null, finish: null },
      { costCodeId: 9, code: '09-900', name: 'Painting', budget: 400, start: '2026-12-01', finish: '2026-12-20' },
    ];
    const merged = mergeProcoreBudget(current, incoming, newId);
    // Matched by code the first time: Procore's budget, our name, zone and dates (Procore had none).
    expect(merged.packages[0]).toEqual({ ...current[0], budget: 1500, procoreCostCodeId: 3 });
    expect(merged.packages.slice(1, 3)).toEqual([current[1], current[2]]);
    expect(merged.packages[3]).toEqual({ id: 'new-1', code: '09-900', name: 'Painting', budget: 400, start: '2026-12-01', finish: '2026-12-20', zoneId: null, procoreCostCodeId: 9 });
    expect(merged.changed).toEqual([{ id: 'a', label: '03-300 Concrete (our name)', budget: [1000, 1500] }]);
    expect(merged.added).toEqual(['09-900 Painting']);
    expect(merged.gone).toEqual(['05-100 Steel']);

    // Next time it's found by its cost code, even renamed here; Procore's dates win when it has them.
    const again = mergeProcoreBudget(
      merged.packages.map((p) => (p.id === 'a' ? { ...p, code: 'C1' } : p)),
      [{ ...incoming[0]!, start: '2026-11-03', finish: '2026-11-30' }, { costCodeId: 4, code: '04-200', name: 'Masonry', budget: 50, start: null, finish: null }],
      newId,
    );
    expect(again.packages.find((p) => p.id === 'a')).toMatchObject({ code: 'C1', budget: 1500, start: '2026-11-03', finish: '2026-11-30' });
    expect(again.changed).toEqual([{ id: 'a', label: 'C1 Concrete (our name)', dates: ['2026-11-01 → 2026-11-10', '2026-11-03 → 2026-11-30'] }]);
    // No dates in Procore: added without them, for the person to fill in.
    const masonry = again.packages.find((p) => p.code === '04-200')!;
    expect(needsDates(masonry)).toBe(true);
    expect(again.gone).toEqual(['05-100 Steel', '09-900 Painting']);
  });

  it('works out a report’s snapshot: carries over what wasn’t reported, flags drops and jumps', () => {
    const plan = { packages: [pkg(), pkg({ id: 'p2', code: '1.2', budget: 3000, start: '2026-11-06', finish: '2026-11-15' })] };
    const snap = buildEvSnapshot(plan, { p2: { pct: 30, note: ' Rework ' } }, { p1: 100, p2: 50 }, '2026-11-10');
    expect(snap.packages.map((p) => [p.id, p.pct, p.previousPct, p.flags, p.note])).toEqual([
      ['p1', 100, 100, ['notReported'], null],
      ['p2', 30, 50, ['down'], 'Rework'],
    ]);
    expect(snap.bac).toBe(4000);
    expect(snap.ev).toBeCloseTo(1000 + 900);
    expect(snap.pv).toBeCloseTo(1000 + 1500);
    expect(snap.sv).toBeCloseTo(1900 - 2500);
    expect(snap.spi).toBeCloseTo(1900 / 2500);
    expect(buildEvSnapshot(plan, { p1: { pct: 40 } }, {}, '2026-11-10').packages[0]!.flags).toEqual(['jump']);
    expect(buildEvSnapshot(plan, { p1: { pct: 20 } }, {}, '2026-10-01').spi).toBeNull(); // Nothing planned yet.
  });

  it('a % that goes down needs a note', () => {
    expect(evMissingNotes({ p1: { pct: 20 }, p2: { pct: 10, note: 'Rework' }, p3: { pct: 60 } }, { p1: 30, p2: 50, p3: 40 })).toEqual(['p1']);
  });
});

describe('earned value progress', () => {
  const plan = { packages: [pkg(), pkg({ id: 'p2', code: '1.2', budget: 3000, start: '2026-11-06', finish: '2026-11-15' })] };

  it('values the current plan at the last report’s %s, or 0 before any report', () => {
    const status = evStatus(plan, { packages: [{ ...pkg(), pct: 100, previousPct: 0, plannedPct: 0, ev: 0, pv: 0, note: null, flags: [] }] }, '2026-11-10');
    expect(status.packages.map((p) => [p.id, p.pct, p.ev])).toEqual([
      ['p1', 100, 1000],
      ['p2', 0, 0],
    ]);
    expect(status.pv).toBeCloseTo(2500);
    expect(status.spi).toBeCloseTo(1000 / 2500);
    expect(evStatus(plan, null, '2026-11-10').ev).toBe(0);
  });

  it('draws the plan line from nothing before the start to the full budget at the finish', () => {
    const curve = plannedCurve(plan.packages);
    expect(curve[0]).toEqual({ date: '2026-10-31', pv: 0 });
    expect(curve.at(-1)).toEqual({ date: '2026-11-15', pv: 4000 });
    expect(curve.map((c) => c.date)).toEqual(['2026-10-31', '2026-11-07', '2026-11-14', '2026-11-15']);
    expect(plannedCurve([])).toEqual([]);
    // A two-year job stays within the point limit.
    expect(plannedCurve([pkg({ finish: '2028-11-01' })], 60).length).toBeLessThanOrEqual(60);
  });

  it('forecasts the finish as the plan’s length ÷ SPI', () => {
    const span = { start: '2026-11-01', finish: '2026-11-10' };
    expect(forecastFinish(span, 1)).toBe('2026-11-10');
    expect(forecastFinish(span, 0.5)).toBe('2026-11-20');
    expect(forecastFinish(span, 2)).toBe('2026-11-05');
    expect(forecastFinish(span, null)).toBeNull();
    expect(forecastFinish(span, 0.05)).toBeNull();
    expect(daysBetween('2026-11-10', '2026-11-20')).toBe(10);
  });
});

describe('earned value on the company dashboard', () => {
  it('sums a project up as % of its budget, with no money', () => {
    const plan = { packages: [pkg(), pkg({ id: 'p2', code: '1.2', budget: 3000, start: '2026-11-06', finish: '2026-11-15' })] };
    const report = (date: string, p1: number, p2: number) => ({ ...buildEvSnapshot(plan, { p1: { pct: p1 }, p2: { pct: p2 } }, {}, date), date });
    const entry = evDashboardEntry(plan, [report('2026-11-05', 40, 0), report('2026-11-10', 100, 20)], '2026-11-12')!;
    expect(entry.reports).toEqual([
      { date: '2026-11-05', pct: 10 },
      { date: '2026-11-10', pct: 40 },
    ]);
    expect(entry).toMatchObject({ start: '2026-11-01', finish: '2026-11-15', asOf: '2026-11-10', donePct: 40, plannedPct: 62.5, spi: 0.64 });
    expect(evDashboardEntry(plan, [report('2026-11-10', 100, 23)], '2026-11-12')!.donePct).toBeCloseTo(42.25); // Not rounded twice.
    expect(entry.plan.at(-1)).toEqual({ date: '2026-11-15', pct: 100 });
    expect(JSON.stringify(entry)).not.toMatch(/budget|"ev"|"pv"/);
    // Before any report: valued today at 0% done.
    expect(evDashboardEntry(plan, [], '2026-11-05')).toMatchObject({ asOf: '2026-11-05', donePct: 0, reports: [] });
    expect(evDashboardEntry({ packages: [] }, [], '2026-11-05')).toBeNull();
  });
});
