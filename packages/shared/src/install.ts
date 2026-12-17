// "Add Site Streak to your home screen": the steps for the phone and browser someone is using
// (apps/web/src/shell/InstallPrompt.tsx). Only on the website on a phone or tablet, never in the
// store apps or once it's opened from the home screen. Computers don't get it: admins use the
// website there, in the browser.
//
// The browser names and menu labels below are what each browser shows (checked Dec 2026). They
// change now and then, so each step names the usual label and an "or" where browsers differ.

export type InstallDevice = 'ios' | 'android';
export type InstallBrowser = 'safari' | 'chrome' | 'edge' | 'firefox' | 'samsung' | 'opera' | 'inApp' | 'other';
/** The button to look for, drawn next to the step. */
export type InstallIcon = 'share' | 'dots' | 'kebab' | 'menu' | 'addBox';

/** One step. `**text**` is shown in bold: the words to look for on screen. */
export type InstallStep = { text: string; icon?: InstallIcon };

export type InstallGuide = {
  device: InstallDevice;
  browser: InstallBrowser;
  /** "On iPhone, in Safari" etc. */
  where: string;
  steps: InstallStep[];
  /** Another app's built-in browser (Facebook, Instagram, Gmail…): it can't add to the home screen. */
  openElsewhere: boolean;
};

/** Phone or tablet. iPads say "Macintosh" like a Mac, but have a touch screen. */
export function installDeviceOf(userAgent: string, touchPoints: number): InstallDevice | null {
  if (/iPhone|iPad|iPod/i.test(userAgent)) return 'ios';
  if (/Macintosh/.test(userAgent) && touchPoints > 1) return 'ios';
  if (/Android/i.test(userAgent)) return 'android';
  return null;
}

/**
 * Which browser. Order matters: the others also say "Chrome" or "Safari". Apps that open links in
 * their own browser (social apps, Gmail, Google's app, Android web views) count as in-app.
 */
export function installBrowserOf(userAgent: string): InstallBrowser {
  if (/FBAN|FBAV|FB_IAB|Instagram|LinkedInApp|Twitter|Snapchat|musical_ly|BytedanceWebview|Line\/|MicroMessenger|GSA\/|GmailApp|; wv\)/.test(userAgent)) return 'inApp';
  if (/Edg(A|iOS)?\//.test(userAgent)) return 'edge';
  if (/SamsungBrowser\//.test(userAgent)) return 'samsung';
  if (/OPR\/|OPT\/|OPiOS\//.test(userAgent)) return 'opera';
  if (/Firefox\/|FxiOS\//.test(userAgent)) return 'firefox';
  if (/Chrome\/|CriOS\//.test(userAgent)) return 'chrome';
  if (/Safari\//.test(userAgent)) return 'safari';
  return 'other';
}

const NAME: Record<Exclude<InstallBrowser, 'inApp' | 'other'>, string> = {
  safari: 'Safari',
  chrome: 'Chrome',
  edge: 'Edge',
  firefox: 'Firefox',
  samsung: 'Samsung Internet',
  opera: 'Opera',
};

const addIos: InstallStep = { text: 'Tap **Add to Home Screen** (scroll down the list to find it).', icon: 'addBox' };
const confirmIos: InstallStep = { text: 'Leave **Open as Web App** on if you see it, then tap **Add**.' };

const IOS: Record<InstallBrowser, InstallStep[]> = {
  safari: [{ text: 'Tap the **Share** button. Can’t see it? Tap **⋯** first.', icon: 'share' }, addIos, confirmIos],
  chrome: [{ text: 'Tap the **Share** button at the top, next to the web address. Can’t see it? Tap **⋯** and then **Share**.', icon: 'share' }, addIos, confirmIos],
  edge: [{ text: 'Tap the **⋯** menu at the bottom.', icon: 'dots' }, { text: 'Tap **Share**.', icon: 'share' }, addIos, confirmIos],
  firefox: [{ text: 'Tap the **☰** menu at the bottom.', icon: 'menu' }, { text: 'Tap **Share**.', icon: 'share' }, addIos, confirmIos],
  opera: [{ text: 'Tap the **☰** menu at the bottom.', icon: 'menu' }, { text: 'Tap **Share**.', icon: 'share' }, addIos, confirmIos],
  samsung: [],
  inApp: [
    { text: 'This page is open inside another app, which can’t add it to your home screen.' },
    { text: 'Tap that app’s **⋯** menu and choose **Open in Safari** (or **Open in browser**). Or copy the link below and paste it into Safari.', icon: 'dots' },
    { text: 'In Safari, tap **Share** and then **Add to Home Screen**.', icon: 'share' },
  ],
  other: [
    { text: 'Find your browser’s **Share** button (it may be in its menu).', icon: 'share' },
    addIos,
    { text: 'No such option? Copy the link below, open it in **Safari** and do the same there.' },
  ],
};

const installAndroid: InstallStep = { text: 'Tap **Install** (or **Add**) to finish.' };

const ANDROID: Record<InstallBrowser, InstallStep[]> = {
  chrome: [{ text: 'Tap the **⋮** menu at the top right.', icon: 'kebab' }, { text: 'Tap **Add to Home screen** (or **Install app**).', icon: 'addBox' }, installAndroid],
  samsung: [{ text: 'Tap the **☰** menu at the bottom right.', icon: 'menu' }, { text: 'Tap **Add page to** (or **Add to**), then **Home screen**.', icon: 'addBox' }, installAndroid],
  edge: [{ text: 'Tap the **⋯** menu at the bottom.', icon: 'dots' }, { text: 'Tap **Add to phone** (swipe the menu along if you can’t see it).', icon: 'addBox' }, installAndroid],
  firefox: [{ text: 'Tap the **⋮** menu.', icon: 'kebab' }, { text: 'Tap **Add app to Home screen** (or **Install**).', icon: 'addBox' }, installAndroid],
  opera: [{ text: 'Tap the **⋮** menu at the top right.', icon: 'kebab' }, { text: 'Tap **Add to Home screen**.', icon: 'addBox' }, installAndroid],
  safari: [],
  inApp: [
    { text: 'This page is open inside another app, which can’t add it to your home screen.' },
    { text: 'Tap that app’s **⋮** menu and choose **Open in Chrome** (or **Open in browser**). Or copy the link below and paste it into Chrome.', icon: 'kebab' },
    { text: 'In Chrome, tap **⋮** and then **Add to Home screen**.', icon: 'addBox' },
  ],
  other: [
    { text: 'Open your browser’s menu (**⋮** or **☰**).', icon: 'kebab' },
    { text: 'Tap **Add to Home screen** or **Install app**.', icon: 'addBox' },
    { text: 'No such option? Copy the link below, open it in **Chrome** and do the same there.' },
  ],
};

/** The steps for this phone and browser, or null on a computer (no popup there). */
export function installGuideFor(env: { userAgent: string; touchPoints: number }): InstallGuide | null {
  const device = installDeviceOf(env.userAgent, env.touchPoints);
  if (!device) return null;
  let browser = installBrowserOf(env.userAgent);
  // Safari doesn't run on Android, nor Samsung Internet on an iPhone: treat a mixed-up user agent as unknown.
  if ((device === 'ios' && browser === 'samsung') || (device === 'android' && browser === 'safari')) browser = 'other';
  const phone = device === 'ios' ? (/iPad/.test(env.userAgent) || /Macintosh/.test(env.userAgent) ? 'iPad' : 'iPhone') : 'Android';
  const where = browser === 'inApp' ? `On ${phone}, inside another app` : browser === 'other' ? `On ${phone}` : `On ${phone}, in ${NAME[browser]}`;
  return { device, browser, where, steps: (device === 'ios' ? IOS : ANDROID)[browser], openElsewhere: browser === 'inApp' };
}
