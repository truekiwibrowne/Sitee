import { describe, expect, it } from 'vitest';
import { browserOf, checkInDue, deviceFacts, versionDate } from './devices.js';

const ua = {
  iphoneSafari: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
  iphoneChrome: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/130.0 Mobile/15E148 Safari/604.1',
  androidChrome: 'Mozilla/5.0 (Linux; Android 14; SM-A146B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36',
  samsung: 'Mozilla/5.0 (Linux; Android 14; SM-A146B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0 Mobile Safari/537.36',
  edge: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36 Edg/130.0',
  firefox: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14.1; rv:132.0) Gecko/20100101 Firefox/132.0',
};

describe('device check-ins', () => {
  it('tells browsers apart, even the ones that also say Chrome or Safari', () => {
    expect(browserOf(ua.iphoneSafari)).toBe('safari');
    expect(browserOf(ua.iphoneChrome)).toBe('chrome');
    expect(browserOf(ua.androidChrome)).toBe('chrome');
    expect(browserOf(ua.samsung)).toBe('samsung');
    expect(browserOf(ua.edge)).toBe('edge');
    expect(browserOf(ua.firefox)).toBe('firefox');
    expect(browserOf('curl/8.0')).toBe('other');
  });

  it('takes the country from the IP lookup, not the language setting', () => {
    const base = { userAgent: ua.iphoneSafari, language: 'en-NZ', timezone: 'Asia/Bangkok', installed: false, appVersion: 'dev' };
    expect(deviceFacts({ ...base, country: 'TH' }).country).toBe('TH');
    expect(deviceFacts({ ...base, country: null }).country).toBeNull();
    expect(deviceFacts({ ...base, country: 'nz' }).country).toBeNull();
  });

  it('describes an installed app as installed, whatever its browser', () => {
    expect(deviceFacts({ userAgent: ua.androidChrome, language: 'en-UG', timezone: 'Africa/Kampala', installed: true, appVersion: 'abc · 2026-11-06', country: 'UG' })).toEqual({
      appVersion: 'abc · 2026-11-06', platform: 'android', runtime: 'installed', timezone: 'Africa/Kampala', language: 'en-UG', country: 'UG',
    });
    expect(deviceFacts({ userAgent: ua.iphoneSafari, language: 'en', timezone: 'Europe/London', installed: false, appVersion: 'dev', country: null }).runtime).toBe('safari');
  });

  it('checks in once a day per device and person', () => {
    const now = Date.UTC(2026, 10, 6, 12);
    expect(checkInDue(null, 'u1', now)).toBe(true);
    expect(checkInDue({ at: now - 3_600_000, uid: 'u1' }, 'u1', now)).toBe(false);
    expect(checkInDue({ at: now - 3_600_000, uid: 'u2' }, 'u1', now)).toBe(true); // Someone else signed in.
    expect(checkInDue({ at: now - 20 * 3_600_000, uid: 'u1' }, 'u1', now)).toBe(true);
  });

  it('reads the build date out of a version, for sorting', () => {
    expect(versionDate('b08f042 · 2026-11-05')).toBe('2026-11-05');
    expect(versionDate('dev')).toBe('');
  });
});
