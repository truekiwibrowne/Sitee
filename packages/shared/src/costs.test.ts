import { describe, expect, it } from 'vitest';
import {
  addMonths,
  budgetFieldsSchema,
  budgetSummary,
  costFieldsSchema,
  moneySecretIn,
  moneySecretInFields,
  STARTER_COSTS,
  paymentDates,
  paymentNzd,
  upcomingPayments,
  type BudgetFields,
  type CostFields,
} from './costs.js';

// The back-of-house Costs page: payment dates, NZ$ sums against the launch and first-year
// budgets, and no card or bank details.

const cost = (over: Partial<CostFields> = {}): CostFields => ({
  what: 'Thing',
  serviceId: '',
  category: 'tools',
  amount: 10,
  currency: 'NZD',
  every: 'once',
  date: '2027-01-10',
  ends: '',
  paidThrough: '',
  chargedNzd: null,
  notes: '',
  ...over,
});

const budget = (over: Partial<BudgetFields> = {}): BudgetFields => ({ launchBudgetNzd: 500, yearBudgetNzd: 1000, launchDate: '2027-01-31', rates: { USD: 1.75 }, ...over });

describe('addMonths', () => {
  it('keeps the day, or the last day of a shorter month', () => {
    expect(addMonths('2027-01-15', 1)).toBe('2027-02-15');
    expect(addMonths('2027-01-31', 1)).toBe('2027-02-28');
    expect(addMonths('2028-01-31', 1)).toBe('2028-02-29');
    expect(addMonths('2027-11-30', 2)).toBe('2028-01-30');
    expect(addMonths('2027-01-31', 12)).toBe('2028-01-31');
  });
});

describe('paymentDates', () => {
  it('a one-off cost is paid once, if it falls in the window', () => {
    expect(paymentDates(cost(), '2027-01-01', '2027-01-31')).toEqual(['2027-01-10']);
    expect(paymentDates(cost(), '2027-02-01', '2027-12-31')).toEqual([]);
  });

  it('a monthly cost on the 31st stays on the 31st after a short month', () => {
    expect(paymentDates(cost({ every: 'monthly', date: '2027-01-31' }), '2027-01-01', '2027-04-30')).toEqual(['2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30']);
  });

  it('stops at the end date and starts at the window', () => {
    const c = cost({ every: 'monthly', date: '2027-01-05', ends: '2027-03-05' });
    expect(paymentDates(c, '2027-02-01', '2027-12-31')).toEqual(['2027-02-05', '2027-03-05']);
  });

  it('a yearly cost repeats each year', () => {
    expect(paymentDates(cost({ every: 'yearly', date: '2026-12-20' }), '2026-01-01', '2028-12-31')).toEqual(['2026-12-20', '2027-12-20', '2028-12-20']);
  });
});

describe('paymentNzd', () => {
  it('uses NZ$ as is, other currencies at the budget rate, and what was charged once paid', () => {
    expect(paymentNzd(cost({ amount: 11.5 }), false, {})).toBe(11.5);
    expect(paymentNzd(cost({ amount: 99, currency: 'USD' }), false, { USD: 1.75 })).toBe(173.25);
    expect(paymentNzd(cost({ amount: 99, currency: 'USD', chargedNzd: 171.2 }), true, { USD: 1.75 })).toBe(171.2);
    // Not paid yet: the charged amount is ignored for planned payments.
    expect(paymentNzd(cost({ amount: 99, currency: 'USD', chargedNzd: 171.2 }), false, { USD: 1.75 })).toBe(173.25);
  });

  it("can't tell without an amount or a rate", () => {
    expect(paymentNzd(cost({ amount: null }), false, {})).toBeNull();
    expect(paymentNzd(cost({ amount: 25, currency: 'USD' }), false, {})).toBeNull();
  });
});

describe('budgetSummary', () => {
  const costs = [
    { id: 'name', fields: cost({ what: 'Name reservation', amount: 11.5, date: '2026-12-16', paidThrough: '2026-12-16' }) },
    { id: 'play', fields: cost({ what: 'Google Play', amount: 25, currency: 'USD', date: '2026-12-22' }) },
    { id: 'apple', fields: cost({ what: 'Apple', amount: 99, currency: 'USD', every: 'yearly', date: '2026-12-22', paidThrough: '2026-12-22', chargedNzd: 170 }) },
    { id: 'company', fields: cost({ what: 'Incorporation', amount: null, date: '2027-01-05', category: 'company' }) },
    { id: 'domain', fields: cost({ what: 'Domain', amount: 20, currency: 'USD', every: 'yearly', date: '2026-11-12', paidThrough: '2026-11-12', chargedNzd: 34.4 }) },
    { id: 'later', fields: cost({ what: 'Lawyer', amount: 600, date: '2027-03-01', category: 'legal' }) },
  ];

  it('splits launch from the first year, with paid, planned, left and unknowns', () => {
    const s = budgetSummary(costs, budget());
    // Launch: paid 11.50 + 170 + 34.40; planned Google Play 25 × 1.75 = 43.75; incorporation unknown.
    expect(s.launch).toMatchObject({ to: '2027-01-31', budgetNzd: 500, paidNzd: 215.9, plannedNzd: 43.75, leftNzd: 240.35, unknown: 1 });
    // First year (1 Feb 2027 to 31 Jan 2028): lawyer 600, domain renewal 20 × 1.75 = 35, Apple renewal 99 × 1.75 = 173.25.
    expect(s.firstYear).toMatchObject({ from: '2027-02-01', to: '2028-01-31', budgetNzd: 1000, paidNzd: 0, plannedNzd: 808.25, leftNzd: 191.75, unknown: 0 });
  });

  it('leaves "left" empty until a budget is set', () => {
    const s = budgetSummary(costs, budget({ launchBudgetNzd: null }));
    expect(s.launch.leftNzd).toBeNull();
    expect(s.launch.paidNzd).toBe(215.9);
  });

  it('lists unpaid payments due in the next 60 days', () => {
    const up = upcomingPayments(costs, budget(), '2026-12-16');
    expect(up.map((p) => [p.costId, p.date, p.nzd])).toEqual([
      ['play', '2026-12-22', 43.75],
      ['company', '2027-01-05', null],
    ]);
  });
});

describe('the forms', () => {
  it('checks amounts, dates and end dates', () => {
    expect(costFieldsSchema.safeParse(cost()).success).toBe(true);
    expect(costFieldsSchema.safeParse(cost({ what: ' ' })).success).toBe(false);
    expect(costFieldsSchema.safeParse(cost({ amount: -1 })).success).toBe(false);
    expect(costFieldsSchema.safeParse(cost({ amount: 1.005 })).success).toBe(false);
    expect(costFieldsSchema.safeParse(cost({ amount: 0.1 + 0.2 })).success).toBe(true);
    expect(costFieldsSchema.safeParse(cost({ date: '2027-02-30' })).success).toBe(false);
    expect(costFieldsSchema.safeParse(cost({ every: 'monthly', ends: '2027-01-01' })).success).toBe(false);
    expect(costFieldsSchema.safeParse(cost({ every: 'monthly', ends: '2027-06-10' })).success).toBe(true);
  });

  it('the budget takes rates for other currencies only', () => {
    expect(budgetFieldsSchema.safeParse(budget()).success).toBe(true);
    expect(budgetFieldsSchema.safeParse(budget({ rates: { NZD: 1 } as never })).success).toBe(false);
    expect(budgetFieldsSchema.safeParse(budget({ rates: { USD: 0 } })).success).toBe(false);
  });
});

describe('moneySecretIn', () => {
  it('lets ordinary notes through', () => {
    for (const ok of ['', 'Paid on the company card', 'Invoice INV-2026-0042', 'US$99 a year, renews 22 Dec', 'NZBN 9429000000002', 'Order 1234 5678']) {
      expect(moneySecretIn(ok), ok).toBeNull();
    }
  });

  it('turns away card numbers, bank accounts and security codes', () => {
    expect(moneySecretIn('card 4111 1111 1111 1111')).toBe('a card number');
    expect(moneySecretIn('4242424242424242')).toBe('a card number');
    expect(moneySecretIn('pay into 12-3456-0123456-00')).toBe('a bank account number');
    expect(moneySecretIn('GB82 WEST 1234 5698 7654 32')).toBe('a bank account number');
    expect(moneySecretIn('CVV 123')).toBe('a card security code');
    expect(moneySecretIn('password: hunter2!')).toBe('a password');
  });
});

describe('the starter costs', () => {
  it('are valid, planned and hold no card details', () => {
    for (const c of STARTER_COSTS) {
      expect(costFieldsSchema.parse(c.fields), c.id).toEqual(c.fields);
      expect(moneySecretInFields(c.fields), c.id).toBeNull();
    }
    expect(new Set(STARTER_COSTS.map((c) => c.id)).size).toBe(STARTER_COSTS.length);
  });

  it('upcoming leaves out NZ$0 payments', () => {
    const up = upcomingPayments(STARTER_COSTS, budget(), '2026-12-16');
    expect(up.some((p) => p.costId === 'firebase')).toBe(false);
    expect(up.map((p) => p.costId)).toEqual(['nz-name', 'nz-incorporation', 'google-play', 'apple-developer', 'lawyer']);
  });
});
