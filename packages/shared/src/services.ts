import { z } from 'zod';
import { timestamp } from './common.js';

// The back-of-house Accounts page (docs/BACK_OF_HOUSE.md): every outside service Site Streak
// runs on, with the username or email used to sign in to each, so we remember which login goes
// where. Kept in ops/services/list/{id}. Staff read it (the rules' ops/** read); only the
// staffService Cloud Function writes it.
//
// Never passwords, API keys, tokens or recovery codes: those stay in a password manager.
// `secretIn` turns away anything that obviously looks like one.

export const SERVICES_PATH = 'ops/services/list';

const text = (max: number) => z.string().trim().max(max);

/** Empty, or an https link (no user:password@ in it). */
const consoleUrl = z
  .string()
  .trim()
  .max(300)
  .refine((v) => v === '' || /^https:\/\/[^\s/@]+(\/\S*)?$/.test(v), 'Expected an https:// link');

/** What staff type in. Everything but the service's name may be left blank. */
export const serviceFieldsSchema = z.object({
  service: text(80).min(1, 'Name the service'),
  usedFor: text(400),
  /** The username or email used to sign in. Never the password. */
  signIn: text(120),
  consoleUrl,
  /** e.g. "Free", "US$99 a year". */
  plan: text(120),
  /** Next renewal or payment, "YYYY-MM-DD", or blank. */
  renews: z.union([z.literal(''), z.iso.date()]),
  /** How two-factor works and where the recovery codes are kept (not the codes). */
  twoFactor: text(400),
  notes: text(1000),
});
export type ServiceFields = z.infer<typeof serviceFieldsSchema>;

/** ops/services/list/{id}. */
export const serviceSchema = serviceFieldsSchema.extend({
  createdAt: timestamp,
  updatedAt: timestamp,
  /** Staff uid of the last change. */
  updatedBy: z.string(),
});
export type ServiceEntry = z.infer<typeof serviceSchema>;

const docId = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/, 'Expected an id');

export const staffServiceInputSchema = z.discriminatedUnion('action', [
  /** No id: a new entry. */
  z.object({ action: z.literal('save'), id: docId.optional(), fields: serviceFieldsSchema }),
  z.object({ action: z.literal('delete'), id: docId }),
  /** Adds the starter entries that aren't there yet (by their fixed ids). */
  z.object({ action: z.literal('addStarters') }),
]);
export type StaffServiceInput = z.infer<typeof staffServiceInputSchema>;

const SECRET_PATTERNS: { re: RegExp; what: string }[] = [
  { re: /-----BEGIN [A-Z ]*(PRIVATE KEY|CERTIFICATE)-----/, what: 'a private key' },
  // "password: hunter2!" but not "password: in the password manager".
  { re: /\b(password|passwd|pwd|passcode|pin)\s*[:=]\s*(?=\S*[\d\W_])\S{6,}/i, what: 'a password' },
  { re: /\b(api[ _-]?key|secret|token)\s*[:=]\s*(?=\S*\d)\S{12,}/i, what: 'a key or token' },
  { re: /\bBearer\s+[A-Za-z0-9._~+/-]{12,}/, what: 'a token' },
  // Well-known key shapes: Resend, Stripe-style, GitHub, Google, AWS, Slack, Cloudflare-style, JWTs.
  { re: /\b(re|sk|pk|rk)_(live_|test_)?[A-Za-z0-9]{12,}/, what: 'an API key' },
  { re: /\b(ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}|\bgithub_pat_[A-Za-z0-9_]{20,}/, what: 'a GitHub token' },
  { re: /\bAIza[0-9A-Za-z_-]{30,}/, what: 'a Google API key' },
  { re: /\bAKIA[0-9A-Z]{16}\b/, what: 'an AWS key' },
  { re: /\bxox[abprs]-[A-Za-z0-9-]{10,}/, what: 'a Slack token' },
  { re: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\./, what: 'a token' },
  // Lists of recovery codes, e.g. "abcd-1234 efgh-5678 ijkl-9012".
  { re: /(\b[A-Za-z0-9]{4,5}-[A-Za-z0-9]{4,5}\b[\s,;]+){2,}\b[A-Za-z0-9]{4,5}-[A-Za-z0-9]{4,5}\b/, what: 'recovery codes' },
];

/** One long run of letters and digits (at least 24, with both), not a link or an email. */
function longRandomWord(value: string) {
  return value
    .split(/\s+/)
    .some((w) => !/^https?:\/\//i.test(w) && !w.includes('@') && w.length >= 24 && /^[A-Za-z0-9_\-+/=.]+$/.test(w) && /\d/.test(w) && /[A-Za-z]/.test(w));
}

/** What a piece of text looks like it holds that it shouldn't, or null when it's fine. */
export function secretIn(value: string): string | null {
  for (const { re, what } of SECRET_PATTERNS) if (re.test(value)) return what;
  return longRandomWord(value) ? 'a key or token' : null;
}

/** The first field that looks like it holds a secret, for the error message. */
export function secretInFields(fields: ServiceFields): { field: keyof ServiceFields; what: string } | null {
  for (const field of ['service', 'usedFor', 'signIn', 'plan', 'twoFactor', 'notes'] as const) {
    const what = secretIn(fields[field]);
    if (what) return { field, what };
  }
  // A link with a key in its query, e.g. ...?token=abc123.
  if (/[?&](key|token|secret|password|access_token|api_key)=/i.test(fields.consoleUrl)) return { field: 'consoleUrl', what: 'a key or token' };
  return null;
}

export const SERVICE_FIELD_LABEL: Record<keyof ServiceFields, string> = {
  service: 'Service',
  usedFor: 'Used for',
  signIn: 'Sign-in username or email',
  consoleUrl: 'Console link',
  plan: 'Plan or cost',
  renews: 'Renews',
  twoFactor: 'Two-factor and recovery',
  notes: 'Notes',
};

const blank = { signIn: '', renews: '', twoFactor: '', notes: '' };

/**
 * The services Site Streak runs on today. Sign-ins are left blank on purpose: no personal email
 * addresses in the repo. Staff fill them in on the page.
 */
export const STARTER_SERVICES: { id: string; fields: ServiceFields }[] = [
  {
    id: 'firebase',
    fields: {
      ...blank,
      service: 'Firebase / Google Cloud',
      usedFor:
        'Project sitee-eeac7: Hosting (the app, back of house, sitestreak.app), Auth, Firestore, Storage, Cloud Functions and their secrets (Secret Manager), Cloud Monitoring. The Firebase CLI on the laptop signs in with the same Google account.',
      consoleUrl: 'https://console.firebase.google.com/project/sitee-eeac7/overview',
      plan: 'Blaze (pay as you go), kept inside the free quotas',
    },
  },
  {
    id: 'cloudflare',
    fields: {
      ...blank,
      service: 'Cloudflare',
      usedFor:
        'sitestreak.app: domain registrar, DNS (DNS-only to Firebase Hosting), Email Routing (support@, privacy@, admin@, info@ forward to Gmail) and Web Analytics (the CLOUDFLARE_ANALYTICS_TOKEN secret, read-only).',
      consoleUrl: 'https://dash.cloudflare.com/',
      plan: 'Free; the domain renews yearly',
    },
  },
  {
    id: 'github',
    fields: {
      ...blank,
      service: 'GitHub',
      usedFor: 'The code, and CI (lint, typecheck, tests) on pull requests and main. No Firebase access, no deploys.',
      consoleUrl: 'https://github.com/',
      plan: 'Free',
    },
  },
  {
    id: 'resend',
    fields: {
      ...blank,
      service: 'Resend',
      usedFor: 'Sends email from support@sitestreak.app: ticket replies and new tickets to the support inbox (the RESEND_API_KEY secret).',
      consoleUrl: 'https://resend.com/emails',
      plan: 'Free (3,000 a month, 100 a day)',
    },
  },
  {
    id: 'apple-developer',
    fields: {
      ...blank,
      service: 'Apple Developer',
      usedFor: 'The iPhone app: App Store Connect, TestFlight, certificates (docs/APP_STORES.md). App Store Connect is at appstoreconnect.apple.com.',
      consoleUrl: 'https://developer.apple.com/account',
      plan: 'US$99 a year',
    },
  },
  {
    id: 'google-play',
    fields: {
      ...blank,
      service: 'Google Play Console',
      usedFor: 'The Android app (docs/APP_STORES.md).',
      consoleUrl: 'https://play.google.com/console',
      plan: 'US$25 once',
    },
  },
  {
    id: 'procore',
    fields: {
      ...blank,
      service: 'Procore Developers',
      usedFor: 'The Procore connection: the developer app and its sandbox company (docs/INTEGRATIONS.md).',
      consoleUrl: 'https://developers.procore.com/',
      plan: 'Free',
    },
  },
  {
    id: 'gmail',
    fields: {
      ...blank,
      service: 'Gmail (support inbox)',
      usedFor: 'Where support@, privacy@, admin@ and info@sitestreak.app forward to (Cloudflare Email Routing), and where new tickets arrive.',
      consoleUrl: 'https://mail.google.com/',
      plan: 'Free',
    },
  },
  {
    id: 'linear',
    fields: {
      ...blank,
      service: 'Linear',
      usedFor:
        'Sprints, burndowns and the store launch plan (project "Site Streak: store launch", team CAL). The workspace is shared with the Siteapp projects. Claude reaches it through the Linear connector.',
      consoleUrl: 'https://linear.app/site-app',
      plan: 'Check under Settings → Billing',
    },
  },
  {
    id: 'nz-companies',
    fields: {
      ...blank,
      service: 'NZ Companies Register',
      usedFor:
        'Sitee Limited, the New Zealand company that owns the store apps: its name, directors, addresses and the yearly annual return. Its legal name and NZBN must match its D-U-N-S record and both store accounts.',
      consoleUrl: 'https://companies-register.companiesoffice.govt.nz/',
      plan: 'Name reservation NZ$11.50 once; an annual return fee each year',
    },
  },
];
