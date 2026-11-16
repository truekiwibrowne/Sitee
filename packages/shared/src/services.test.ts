import { describe, expect, it } from 'vitest';
import { secretIn, secretInFields, serviceFieldsSchema, STARTER_SERVICES } from './services.js';

// The Accounts page turns away anything that obviously looks like a password, key or token.

describe('secretIn', () => {
  it('lets ordinary notes through', () => {
    for (const ok of [
      '',
      'caleb.example2024@gmail.com',
      'Authenticator app on my phone; recovery codes in the password manager',
      'password: in the password manager',
      'The RESEND_API_KEY secret, set with firebase functions:secrets:set',
      'Domain renews yearly, auto-renew on, card ending in the Cloudflare billing page',
      'https://console.firebase.google.com/project/sitee-eeac7/overview',
      'Two-factor: SMS to my Thai number',
      'Project sitee-eeac7: Hosting, Auth, Firestore',
    ]) {
      expect(secretIn(ok), ok).toBeNull();
    }
  });

  it('turns away passwords, keys, tokens and recovery codes', () => {
    for (const bad of [
      'password: hunter2!',
      'pwd=Tr0ub4dor&3',
      're_123456789abcdefABCDEF',
      'ghp_abcdefghijklmnopqrstuvwxyz0123456789',
      'AIzaSyA1234567890abcdefghijklmnopqrstu',
      'AKIAABCDEFGHIJKLMNOP',
      'token = abcd1234efgh5678',
      'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abc',
      'codes: abcd-1234 efgh-5678 ijkl-9012',
      '-----BEGIN PRIVATE KEY-----',
      'f3a9c1d27b8e4f6a9d0c2b5e7a1f3d9c',
    ]) {
      expect(secretIn(bad), bad).not.toBeNull();
    }
  });

  it('checks every text field and keys in the console link', () => {
    const fields = serviceFieldsSchema.parse({ service: 'X', usedFor: '', signIn: '', consoleUrl: 'https://x.test/?token=abc', plan: '', renews: '', twoFactor: '', notes: '' });
    expect(secretInFields(fields)?.field).toBe('consoleUrl');
    expect(secretInFields({ ...fields, consoleUrl: '', notes: 'password: hunter2!' })?.field).toBe('notes');
  });
});

describe('serviceFieldsSchema', () => {
  it('needs a name, https links and a real date', () => {
    const base = { service: 'X', usedFor: '', signIn: '', consoleUrl: '', plan: '', renews: '', twoFactor: '', notes: '' };
    expect(serviceFieldsSchema.safeParse(base).success).toBe(true);
    expect(serviceFieldsSchema.safeParse({ ...base, service: '  ' }).success).toBe(false);
    expect(serviceFieldsSchema.safeParse({ ...base, consoleUrl: 'http://x.test' }).success).toBe(false);
    expect(serviceFieldsSchema.safeParse({ ...base, consoleUrl: 'https://me:pw@x.test' }).success).toBe(false);
    expect(serviceFieldsSchema.safeParse({ ...base, renews: '2027-02-30' }).success).toBe(false);
    expect(serviceFieldsSchema.safeParse({ ...base, renews: '2027-02-28' }).success).toBe(true);
  });

  it('the starters are valid, have no sign-ins and hold no secrets', () => {
    for (const s of STARTER_SERVICES) {
      expect(serviceFieldsSchema.parse(s.fields)).toEqual(s.fields);
      expect(s.fields.signIn).toBe('');
      expect(secretInFields(s.fields)).toBeNull();
    }
  });
});
