import { useState } from 'react';

// For someone with a work role who is also company admin (UserClaims.admin): one account, two
// screens. "My work" is their own path; "Admin" runs the company. Remembered on this device.

export type AppMode = 'work' | 'admin';
const KEY = 'siteStreak.mode';

export function useAppMode(): [AppMode, (mode: AppMode) => void] {
  const [mode, setMode] = useState<AppMode>(() => {
    try {
      return localStorage.getItem(KEY) === 'admin' ? 'admin' : 'work';
    } catch {
      return 'work';
    }
  });
  const change = (next: AppMode) => {
    setMode(next);
    try {
      localStorage.setItem(KEY, next);
    } catch {
      /* Private window: it just won't be remembered. */
    }
    window.scrollTo(0, 0);
  };
  return [mode, change];
}

export function ModeSwitch({ mode, onChange }: { mode: AppMode; onChange: (mode: AppMode) => void }) {
  return (
    <div role="tablist" aria-label="My work or admin" data-tour="mode-switch" className="grid grid-cols-2 gap-1 rounded-btn border-2 border-card-line bg-white p-1">
      {(
        [
          ['work', 'My work'],
          ['admin', 'Admin'],
        ] as const
      ).map(([m, label]) => (
        <button
          key={m}
          type="button"
          role="tab"
          aria-selected={mode === m}
          onClick={() => onChange(m)}
          className={`min-h-10 rounded-[10px] text-sm font-black ${mode === m ? 'bg-ink text-white' : 'text-muted'}`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
