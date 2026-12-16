import { z } from 'zod';
import { timestamp } from './common.js';
import { secretIn } from './services.js';
import { addDays } from './time.js';

// The back-of-house Costs page (docs/BACK_OF_HOUSE.md section 7): what Site Streak costs to run,
// against a launch budget and a first-year budget, in NZ$. Costs are kept in ops/costs/list/{id}
// and the budget on ops/costs. Staff read them (the rules' ops/** read); only the staffCost Cloud
// Function writes them.
//
// Never card numbers or bank details: `moneySecretIn` turns away anything that looks like one.

export const COSTS_PATH = 'ops/costs/list';
/** The budget doc. Its list of costs is the subcollection COSTS_PATH. */
export const COST_BUDGET_PATH = 'ops/costs';

export const COST_CATEGORIES = ['stores', 'company', 'domainEmail', 'hosting', 'tools', 'legal', 'other'] as const;
export type CostCategory = (typeof COST_CATEGORIES)[number];
export const COST_CATEGORY_LABEL: Record<CostCategory, string> = {
  stores: 'App stores',
  company: 'Company',
  domainEmail: 'Domain and email',
  hosting: 'Hosting',
  tools: 'Tools',
  legal: 'Legal',
  other: 'Other',
};

/** The budget is in NZ$; costs can be charged in any of these. */
export const CURRENCIES = ['NZD', 'USD', 'AUD', 'GBP', 'EUR'] as const;
export type Currency = (typeof CURRENCIES)[number];
export const CURRENCY_SIGN: Record<Currency, string> = { NZD: 'NZ$', USD: 'US$', AUD: 'A$', GBP: '£', EUR: '€' };

export const COST_EVERY = ['once', 'monthly', 'yearly'] as const;
export type CostEvery = (typeof COST_EVERY)[number];

const text = (max: number) => z.string().trim().max(max);
const isoDate = z.iso.date();
const optionalDate = z.union([z.literal(''), isoDate]);
/** Money: 0 to 1,000,000, at most 2 decimal places. */
const money = z
  .number()
  .min(0)
  .max(1_000_000)
  .refine((n) => Math.abs(Math.round(n * 100) - n * 100) < 1e-6, 'At most 2 decimal places');

/** What staff type in for one cost. */
export const costFieldsSchema = z
  .object({
    what: text(120).min(1, 'Say what the cost is'),
    /** The Accounts entry it belongs to (ops/services/list/{id}), or blank. */
    serviceId: z.union([z.literal(''), z.string().regex(/^[A-Za-z0-9_-]{1,64}$/)]),
    category: z.enum(COST_CATEGORIES),
    /** Per payment, in `currency`. Null while the amount is still to be checked. */
    amount: money.nullable(),
    currency: z.enum(CURRENCIES),
    every: z.enum(COST_EVERY),
    /** The (first) payment date. Monthly and yearly costs repeat on the same day from here. */
    date: isoDate,
    /** The last day a monthly or yearly cost is paid (e.g. cancelled), or blank: it carries on. */
    ends: optionalDate,
    /** Payments on or before this date are paid; later ones are planned. Blank: none paid yet. */
    paidThrough: optionalDate,
    /** The NZ$ the card was actually charged per payment, from the statement, once known. */
    chargedNzd: money.nullable(),
    notes: text(1000),
  })
  .refine((c) => c.every === 'once' || c.ends === '' || c.ends >= c.date, { path: ['ends'], message: 'Ends before it starts' });
export type CostFields = z.infer<typeof costFieldsSchema>;

/** ops/costs/list/{id}. */
export const costSchema = costFieldsSchema.and(z.object({ createdAt: timestamp, updatedAt: timestamp, updatedBy: z.string() }));
export type CostEntry = z.infer<typeof costSchema>;

export const COST_FIELD_LABEL: Record<keyof CostFields, string> = {
  what: 'What',
  serviceId: 'Account',
  category: 'Category',
  amount: 'Amount',
  currency: 'Currency',
  every: 'How often',
  date: 'Date',
  ends: 'Ends',
  paidThrough: 'Paid up to',
  chargedNzd: 'NZ$ charged',
  notes: 'Notes',
};

/** The budget, on ops/costs. */
export const budgetFieldsSchema = z.object({
  /** Everything paid up to and including the launch date. Null: not set yet. */
  launchBudgetNzd: money.nullable(),
  /** The 12 months after the launch date. Null: not set yet. */
  yearBudgetNzd: money.nullable(),
  launchDate: isoDate,
  /** NZ$ for one unit of each other currency, for costs not yet charged, e.g. { USD: 1.75 }. */
  rates: z.partialRecord(z.enum(CURRENCIES).exclude(['NZD']), z.number().positive().max(1000)),
});
export type BudgetFields = z.infer<typeof budgetFieldsSchema>;

/** ops/costs. */
export const budgetSchema = budgetFieldsSchema.extend({ updatedAt: timestamp, updatedBy: z.string() });
export type BudgetEntry = z.infer<typeof budgetSchema>;

export const DEFAULT_BUDGET: BudgetFields = { launchBudgetNzd: null, yearBudgetNzd: null, launchDate: '2027-01-31', rates: {} };

const docId = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/, 'Expected an id');

export const staffCostInputSchema = z.discriminatedUnion('action', [
  /** No id: a new cost. */
  z.object({ action: z.literal('save'), id: docId.optional(), fields: costFieldsSchema }),
  z.object({ action: z.literal('delete'), id: docId }),
  z.object({ action: z.literal('saveBudget'), fields: budgetFieldsSchema }),
  /** Adds the starter costs that aren't there yet (by their fixed ids). */
  z.object({ action: z.literal('addStarters') }),
]);
export type StaffCostInput = z.infer<typeof staffCostInputSchema>;

// ---- No card or bank details ----

/** A card number: 13 to 19 digits, maybe in groups, that passes the Luhn check. */
function cardNumberIn(value: string) {
  for (const m of value.matchAll(/\b\d(?:[ -]?\d){12,18}\b/g)) {
    const digits = m[0].replace(/\D/g, '');
    // A New Zealand Business Number (13 digits starting 94) isn't a card, and is fine to note.
    if (digits.length === 13 && digits.startsWith('94')) continue;
    let sum = 0;
    for (let i = 0; i < digits.length; i++) {
      let d = Number(digits[digits.length - 1 - i]);
      if (i % 2 === 1) d = d * 2 > 9 ? d * 2 - 9 : d * 2;
      sum += d;
    }
    if (sum % 10 === 0) return true;
  }
  return false;
}

/** What a piece of text looks like it holds that it shouldn't (card, bank account, password, key), or null. */
export function moneySecretIn(value: string): string | null {
  if (cardNumberIn(value)) return 'a card number';
  // A New Zealand bank account, e.g. 12-3456-0123456-00, or an IBAN.
  if (/\b\d{2}[- ]\d{4}[- ]\d{7}[- ]\d{2,3}\b/.test(value)) return 'a bank account number';
  if (/\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){3,7}\b/.test(value)) return 'a bank account number';
  if (/\b(cvv|cvc|security code)\b\s*[:=]?\s*\d{3,4}\b/i.test(value)) return 'a card security code';
  return secretIn(value);
}

/** The first text field that looks like it holds a secret, for the error message. */
export function moneySecretInFields(fields: CostFields): { field: keyof CostFields; what: string } | null {
  for (const field of ['what', 'notes'] as const) {
    const what = moneySecretIn(fields[field]);
    if (what) return { field, what };
  }
  return null;
}

// ---- The sums ----

const pad = (n: number) => String(n).padStart(2, '0');

/** `months` months after `iso`, on the same day, or the month's last day when it's shorter. */
export function addMonths(iso: string, months: number): string {
  const [y, m, d] = iso.split('-').map(Number) as [number, number, number];
  const total = y * 12 + (m - 1) + months;
  const year = Math.floor(total / 12);
  const month = (total % 12) + 1;
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return `${year}-${pad(month)}-${pad(Math.min(d, last))}`;
}

/** The payment dates of a cost from `from` to `to` (both included, "YYYY-MM-DD"). */
export function paymentDates(cost: Pick<CostFields, 'every' | 'date' | 'ends'>, from: string, to: string): string[] {
  if (cost.every === 'once') return cost.date >= from && cost.date <= to ? [cost.date] : [];
  const step = cost.every === 'monthly' ? 1 : 12;
  const last = cost.ends && cost.ends < to ? cost.ends : to;
  const out: string[] = [];
  // Counted from the first date each time, so the 31st stays the 31st after a short month.
  for (let k = 0; ; k++) {
    const at = addMonths(cost.date, k * step);
    if (at > last) break;
    if (at >= from) out.push(at);
    if (k > 12 * 200) break; // can't happen with real dates; stops a runaway loop
  }
  return out;
}

export const roundCents = (n: number) => Math.round(n * 100) / 100;

/** One payment in NZ$: what was charged once paid and known, else the amount at the budget's rate. Null when it can't be told yet. */
export function paymentNzd(cost: CostFields, paid: boolean, rates: BudgetFields['rates']): number | null {
  if (paid && cost.chargedNzd !== null) return cost.chargedNzd;
  if (cost.amount === null) return null;
  if (cost.currency === 'NZD') return cost.amount;
  const rate = rates[cost.currency];
  return rate === undefined ? null : roundCents(cost.amount * rate);
}

export type Payment = { costId: string; what: string; category: CostCategory; date: string; paid: boolean; nzd: number | null };

/** Every payment of the given costs from `from` to `to`, by date. */
export function payments(costs: { id: string; fields: CostFields }[], budget: BudgetFields, from: string, to: string): Payment[] {
  const out: Payment[] = [];
  for (const { id, fields } of costs) {
    for (const date of paymentDates(fields, from, to)) {
      const paid = fields.paidThrough !== '' && date <= fields.paidThrough;
      out.push({ costId: id, what: fields.what, category: fields.category, date, paid, nzd: paymentNzd(fields, paid, budget.rates) });
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.what.localeCompare(b.what));
}

export type PeriodTotals = {
  from: string;
  to: string;
  budgetNzd: number | null;
  paidNzd: number;
  plannedNzd: number;
  /** Budget less paid and planned; null while there's no budget. */
  leftNzd: number | null;
  /** Payments in the period whose NZ$ can't be told yet (amount to check, or no rate). */
  unknown: number;
};

function totals(list: Payment[], from: string, to: string, budgetNzd: number | null): PeriodTotals {
  let paid = 0;
  let planned = 0;
  let unknown = 0;
  for (const p of list) {
    if (p.nzd === null) unknown++;
    else if (p.paid) paid += p.nzd;
    else planned += p.nzd;
  }
  paid = roundCents(paid);
  planned = roundCents(planned);
  return { from, to, budgetNzd, paidNzd: paid, plannedNzd: planned, leftNzd: budgetNzd === null ? null : roundCents(budgetNzd - paid - planned), unknown };
}

/** The earliest date anything is counted from: the launch budget covers everything up to launch. */
const BEGINNING = '2000-01-01';

/**
 * The launch period (everything up to and including the launch date) and the first year (the
 * 12 months after it), each with its budget, paid, planned and what's left, in NZ$.
 */
export function budgetSummary(costs: { id: string; fields: CostFields }[], budget: BudgetFields): { launch: PeriodTotals; firstYear: PeriodTotals } {
  const yearFrom = addDays(budget.launchDate, 1);
  const yearTo = addMonths(budget.launchDate, 12);
  return {
    launch: totals(payments(costs, budget, BEGINNING, budget.launchDate), BEGINNING, budget.launchDate, budget.launchBudgetNzd),
    firstYear: totals(payments(costs, budget, yearFrom, yearTo), yearFrom, yearTo, budget.yearBudgetNzd),
  };
}

/** Payments not yet paid, due from `today` to `days` days later. NZ$0 ones (free tiers) are left out. */
export function upcomingPayments(costs: { id: string; fields: CostFields }[], budget: BudgetFields, today: string, days = 60): Payment[] {
  return payments(costs, budget, today, addDays(today, days)).filter((p) => !p.paid && p.nzd !== 0);
}

// ---- The starter costs ----

const starter = { serviceId: '', amount: null, currency: 'NZD', every: 'once', ends: '', paidThrough: '', chargedNzd: null, notes: '' } as const;

/**
 * What Site Streak is known to cost so far (16 Dec 2026), as planned costs. Amounts not known yet
 * are left blank to check; dates are the launch plan's best guesses. Staff correct them on the page.
 * Services in their free tiers aren't listed (Accounts shows them), except Firebase, which bills
 * if it goes over its free quotas.
 */
export const STARTER_COSTS: { id: string; fields: CostFields }[] = [
  {
    id: 'nz-name',
    fields: { ...starter, what: 'Company name reservation (Sitee Limited)', serviceId: 'nz-companies', category: 'company', amount: 11.5, date: '2026-12-16', notes: 'NZ$10 plus GST.' },
  },
  {
    id: 'nz-incorporation',
    fields: { ...starter, what: 'Incorporating the company', serviceId: 'nz-companies', category: 'company', date: '2026-12-20', notes: 'Amount from the Companies Office when you incorporate.' },
  },
  {
    id: 'nz-annual-return',
    fields: {
      ...starter,
      what: 'Company annual return',
      serviceId: 'nz-companies',
      category: 'company',
      every: 'yearly',
      date: '2027-12-01',
      notes: 'Not due in the year the company is incorporated. Set the date to the filing month the Companies Office gives, and the amount from its fees page.',
    },
  },
  {
    id: 'google-play',
    fields: { ...starter, what: 'Google Play developer account', serviceId: 'google-play', category: 'stores', amount: 25, currency: 'USD', date: '2026-12-22', notes: 'Paid once.' },
  },
  {
    id: 'apple-developer',
    fields: { ...starter, what: 'Apple Developer Program', serviceId: 'apple-developer', category: 'stores', amount: 99, currency: 'USD', every: 'yearly', date: '2027-01-05', notes: 'Needs the company’s D-U-N-S number first.' },
  },
  {
    id: 'domain',
    fields: {
      ...starter,
      what: 'sitestreak.app domain',
      serviceId: 'cloudflare',
      category: 'domainEmail',
      every: 'yearly',
      date: '2026-11-12',
      paidThrough: '2026-11-12',
      notes: 'Bought on Cloudflare. Fill in the amount and the NZ$ charged from Cloudflare → Billing; set the date to the day it was bought.',
    },
  },
  {
    id: 'firebase',
    fields: {
      ...starter,
      what: 'Firebase over the free quotas',
      serviceId: 'firebase',
      category: 'hosting',
      amount: 0,
      every: 'monthly',
      date: '2027-01-01',
      notes: 'Kept inside the free quotas, so NZ$0. If a bill ever comes, put the NZ$ charged here.',
    },
  },
  {
    id: 'lawyer',
    fields: { ...starter, what: 'A lawyer’s read of the privacy policy and terms', category: 'legal', date: '2027-01-15', notes: 'Recommended before launch (docs/LEGAL.md). Put in the quote.' },
  },
];
