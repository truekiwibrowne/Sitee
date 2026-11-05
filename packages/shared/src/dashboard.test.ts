import { describe, expect, it } from 'vitest';
import { chartContribution, chartValue, feedText, firstName, recentWeeks, tvAwake } from './dashboard.js';

describe('dashboard', () => {
  it('first names only', () => {
    expect(firstName('Grace  Foreman')).toBe('Grace');
    expect(firstName(' Sam ')).toBe('Sam');
  });

  it('the ticker leaves out purchases and reviews given', () => {
    expect(feedText({ source: 'review', label: 'Daily site report', amount: 75 })).toBe('finished the daily site report');
    expect(feedText({ source: 'training', label: 'Working at height', amount: 40 })).toBe('passed “Working at height”');
    expect(feedText({ source: 'purchase', label: 'Rain day', amount: -200 })).toBeNull();
    expect(feedText({ source: 'reviewGiven', label: 'Review', amount: 20 })).toBeNull();
  });

  it('TVs sleep outside work hours, including hours past midnight', () => {
    expect(tvAwake('06:00', '18:00', 6 * 60)).toBe(true);
    expect(tvAwake('06:00', '18:00', 18 * 60)).toBe(false);
    expect(tvAwake('06:00', '18:00', 3 * 60)).toBe(false);
    expect(tvAwake('20:00', '04:00', 23 * 60)).toBe(true);
    expect(tvAwake('20:00', '04:00', 2 * 60)).toBe(true);
    expect(tvAwake('20:00', '04:00', 12 * 60)).toBe(false);
    expect(tvAwake('00:00', '00:00', 12 * 60)).toBe(true);
  });
});

describe('admin charts', () => {
  it('a number adds to the total; a pick list counts its answers and the chosen one', () => {
    expect(chartContribution({ fieldType: 'number', answer: null }, 3)).toEqual({ n: 1, total: 3, answer: null, matches: false });
    expect(chartContribution({ fieldType: 'number', answer: null }, 'three')).toBeNull();
    expect(chartContribution({ fieldType: 'pickList', answer: 'Yes' }, 'Yes')).toEqual({ n: 1, total: 1, answer: 'Yes', matches: true });
    expect(chartContribution({ fieldType: 'pickList', answer: 'Yes' }, 'No')).toEqual({ n: 1, total: 0, answer: 'No', matches: false });
    expect(chartContribution({ fieldType: 'pickList', answer: null }, null)).toBeNull();
  });

  it('weeks run oldest first to this week; averages to one decimal', () => {
    expect(recentWeeks('2026-11-05', 3)).toEqual(['2026-W43', '2026-W44', '2026-W45']);
    expect(recentWeeks('2026-01-01', 2)).toEqual(['2025-W52', '2026-W01']);
    expect(chartValue({ fieldType: 'number', sum: 'average' }, { n: 3, total: 10, answers: {} })).toBe(3.3);
    expect(chartValue({ fieldType: 'number', sum: 'total' }, { n: 3, total: 10, answers: {} })).toBe(10);
    expect(chartValue({ fieldType: 'number', sum: 'total' }, undefined)).toBe(0);
  });
});
