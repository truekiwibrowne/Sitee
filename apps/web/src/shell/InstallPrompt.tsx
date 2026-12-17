import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Capacitor } from '@capacitor/core';
import { motion, useReducedMotion } from 'framer-motion';
import { installGuideFor, type InstallIcon } from '@site-streak/shared';
import { isInstalled, useInstallBox } from '../device/install';
import { Brix } from '../ui/Brix';
import { Button } from '../ui/Button';

// "Put Site Streak on your home screen": on the website on a phone or tablet, until it's opened
// from the home screen. The steps suit the phone and browser (packages/shared/src/install.ts).
// "Not now" hides it until the app is next loaded; it isn't remembered, so it comes back.
// Never in the iPhone and Android store apps, and never on a computer.

/** Whether to offer it at all on this device, worked out once per load. */
function guideHere() {
  if (Capacitor.isNativePlatform() || isInstalled()) return null;
  return installGuideFor({ userAgent: navigator.userAgent, touchPoints: navigator.maxTouchPoints ?? 0 });
}

/** The button each step points at, drawn roughly as the browser draws it. */
function StepIcon({ icon }: { icon: InstallIcon }) {
  const paths: Record<InstallIcon, ReactNode> = {
    share: (
      <>
        <path d="M12 3v12M8 7l4-4 4 4" />
        <path d="M8 10H6a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-9a1 1 0 0 0-1-1h-2" />
      </>
    ),
    addBox: (
      <>
        <rect x="4" y="4" width="16" height="16" rx="3" />
        <path d="M12 8v8M8 12h8" />
      </>
    ),
    dots: (
      <>
        <circle cx="6" cy="12" r="1.3" fill="currentColor" />
        <circle cx="12" cy="12" r="1.3" fill="currentColor" />
        <circle cx="18" cy="12" r="1.3" fill="currentColor" />
      </>
    ),
    kebab: (
      <>
        <circle cx="12" cy="6" r="1.3" fill="currentColor" />
        <circle cx="12" cy="12" r="1.3" fill="currentColor" />
        <circle cx="12" cy="18" r="1.3" fill="currentColor" />
      </>
    ),
    menu: <path d="M5 7h14M5 12h14M5 17h14" />,
  };
  return (
    <span className="grid size-10 shrink-0 place-items-center rounded-btn border-2 border-card-line bg-cream text-ink">
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {paths[icon]}
      </svg>
    </span>
  );
}

/** A step's text, with `**words**` in bold. */
function StepText({ text }: { text: string }) {
  return (
    <>
      {text.split(/\*\*(.+?)\*\*/).map((part, i) =>
        i % 2 ? (
          <strong key={i} className="font-black">
            {part}
          </strong>
        ) : (
          part
        ),
      )}
    </>
  );
}

// Kept outside React so signing in (a new screen) doesn't bring it back; a reload does.
let hiddenThisLoad = false;

export function InstallPrompt() {
  const [guide] = useState(guideHere);
  const { install, installed } = useInstallBox();
  const [hidden, setHiddenState] = useState(hiddenThisLoad);
  const setHidden = (value: boolean) => {
    hiddenThisLoad = value;
    setHiddenState(value);
  };
  const [copied, setCopied] = useState(false);
  const reduce = useReducedMotion();
  const box = useRef<HTMLDivElement>(null);

  const open = !!guide && !hidden && !installed;
  useEffect(() => {
    if (!open) return;
    box.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setHidden(true);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);
  if (!open) return null;

  const copyLink = () => {
    void navigator.clipboard
      ?.writeText(window.location.origin)
      .then(() => setCopied(true))
      .catch(() => undefined);
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-ink/40 sm:items-center" onClick={() => setHidden(true)}>
      <motion.div
        ref={box}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="install-title"
        onClick={(e) => e.stopPropagation()}
        initial={reduce ? false : { y: 40, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ type: 'spring', stiffness: 380, damping: 32 }}
        className="flex max-h-[92dvh] w-full max-w-[430px] flex-col gap-4 overflow-y-auto rounded-t-card bg-white px-5 outline-none pt-5 pb-[max(20px,env(safe-area-inset-bottom))] sm:rounded-card"
      >
        <div className="flex items-start gap-3">
          <Brix size={64} mood="cheer" />
          <div className="flex-1">
            <h2 id="install-title" className="text-xl leading-tight font-black">
              Put Site Streak on your home screen
            </h2>
            <p className="mt-1 text-sm text-muted">It opens full screen like any other app, straight from your home screen, with no web address to find.</p>
          </div>
        </div>

        {install ? (
          <>
            <Button
              onClick={() => {
                void install().then((ok) => ok && setHidden(true));
              }}
            >
              Install Site Streak
            </Button>
            <p className="text-center text-sm text-muted">Or do it yourself from the browser’s menu:</p>
          </>
        ) : (
          <p className="text-sm font-black tracking-wider text-muted uppercase">{guide.where}</p>
        )}

        <ol className="flex flex-col gap-3">
          {guide.steps.map((step, i) => (
            <li key={i} className="flex items-center gap-3">
              <span className="grid size-7 shrink-0 place-items-center rounded-full bg-yellow text-sm font-black">{i + 1}</span>
              <span className="flex-1">
                <StepText text={step.text} />
              </span>
              {step.icon && <StepIcon icon={step.icon} />}
            </li>
          ))}
        </ol>

        {(guide.openElsewhere || guide.browser === 'other') && (
          <Button variant="ghost" caps={false} onClick={copyLink}>
            {copied ? 'Link copied' : `Copy the link (${window.location.host})`}
          </Button>
        )}

        <p className="text-sm text-muted">
          {/* iPhone home-screen apps keep their own sign-in, apart from Safari's; Android ones share the browser's. */}
          {guide.device === 'ios' ? 'Then open Site Streak from its icon on your home screen and sign in there.' : 'Then open Site Streak from its icon on your home screen. You’ll still be signed in.'}
        </p>

        <Button variant="ghost" onClick={() => setHidden(true)}>
          Not now
        </Button>
      </motion.div>
    </div>
  );
}
