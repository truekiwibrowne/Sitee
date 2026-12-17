import { describe, expect, it } from 'vitest';
import { installBrowserOf, installGuideFor } from './install.js';

const ua = {
  iphoneSafari: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
  iphoneChrome: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/130.0 Mobile/15E148 Safari/604.1',
  iphoneFirefox: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/132.0 Mobile/15E148 Safari/605.1.15',
  iphoneEdge: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 EdgiOS/130.0 Mobile/15E148 Safari/605.1.15',
  iphoneInstagram: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 350.0.0.0',
  ipadSafari: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15',
  androidChrome: 'Mozilla/5.0 (Linux; Android 14; SM-A146B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36',
  samsung: 'Mozilla/5.0 (Linux; Android 14; SM-A146B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0 Mobile Safari/537.36',
  androidEdge: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36 EdgA/130.0',
  androidFirefox: 'Mozilla/5.0 (Android 14; Mobile; rv:132.0) Gecko/132.0 Firefox/132.0',
  androidOpera: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36 OPR/85.0',
  androidFacebook: 'Mozilla/5.0 (Linux; Android 14; SM-A146B; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/130.0 Mobile Safari/537.36 [FBAN/EMA;FBLC/en_GB;FBAV/400.0]',
  macSafari: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15',
  windowsChrome: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36',
};

const guide = (userAgent: string, touchPoints = 5) => installGuideFor({ userAgent, touchPoints });

describe('add to home screen', () => {
  it('tells browsers apart, including other apps’ built-in browsers', () => {
    expect(installBrowserOf(ua.iphoneSafari)).toBe('safari');
    expect(installBrowserOf(ua.iphoneChrome)).toBe('chrome');
    expect(installBrowserOf(ua.iphoneFirefox)).toBe('firefox');
    expect(installBrowserOf(ua.iphoneEdge)).toBe('edge');
    expect(installBrowserOf(ua.iphoneInstagram)).toBe('inApp');
    expect(installBrowserOf(ua.androidChrome)).toBe('chrome');
    expect(installBrowserOf(ua.samsung)).toBe('samsung');
    expect(installBrowserOf(ua.androidEdge)).toBe('edge');
    expect(installBrowserOf(ua.androidFirefox)).toBe('firefox');
    expect(installBrowserOf(ua.androidOpera)).toBe('opera');
    expect(installBrowserOf(ua.androidFacebook)).toBe('inApp');
  });

  it('gives each phone and browser its own steps', () => {
    expect(guide(ua.iphoneSafari)).toMatchObject({ device: 'ios', browser: 'safari', where: 'On iPhone, in Safari', openElsewhere: false });
    expect(guide(ua.iphoneSafari)!.steps[0]!.icon).toBe('share');
    expect(guide(ua.iphoneChrome)!.where).toBe('On iPhone, in Chrome');
    expect(guide(ua.androidChrome)).toMatchObject({ device: 'android', browser: 'chrome', where: 'On Android, in Chrome' });
    expect(guide(ua.androidChrome)!.steps[0]!.text).toContain('⋮');
    expect(guide(ua.samsung)!.steps[1]!.text).toContain('Add page to');
    expect(guide(ua.androidEdge)!.steps[1]!.text).toContain('Add to phone');
    // Every guide has steps.
    for (const u of Object.values(ua)) {
      const g = guide(u);
      if (g) expect(g.steps.length).toBeGreaterThan(0);
    }
  });

  it('sends people in another app’s browser to Safari or Chrome', () => {
    expect(guide(ua.iphoneInstagram)).toMatchObject({ browser: 'inApp', openElsewhere: true, where: 'On iPhone, inside another app' });
    expect(guide(ua.androidFacebook)!.steps[1]!.text).toContain('Open in Chrome');
  });

  it('knows an iPad from a Mac by its touch screen', () => {
    expect(guide(ua.ipadSafari, 5)).toMatchObject({ device: 'ios', where: 'On iPad, in Safari' });
    expect(guide(ua.macSafari, 0)).toBeNull();
  });

  it('shows nothing on a computer', () => {
    expect(guide(ua.windowsChrome, 0)).toBeNull();
    expect(guide(ua.windowsChrome, 10)).toBeNull(); // A touch-screen laptop.
  });
});
