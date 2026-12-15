import { useState } from 'react';
import { ReportProblem } from './ReportProblem';

/**
 * A small, see-through help button in the bottom corner, above the tab bar, that opens
 * "Report a problem". Out of the way: it fades until it's tapped.
 */
/** `sideNav`: on wide screens the admin app has a side menu, not a tab bar, so the button sits lower. */
export function SupportButton({ sideNav = false }: { sideNav?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        aria-label="Report a problem"
        data-tour="help"
        onClick={() => setOpen(true)}
        className={`fixed right-3 bottom-[calc(84px+env(safe-area-inset-bottom))] z-20 flex size-11 items-center justify-center rounded-full border-2 border-card-line bg-white/60 text-lg font-black text-muted opacity-60 backdrop-blur-sm transition-opacity hover:opacity-100 focus-visible:opacity-100 ${sideNav ? 'lg:right-6 lg:bottom-6' : ''}`}
      >
        ?
      </button>
      {open && <ReportProblem onClose={() => setOpen(false)} />}
    </>
  );
}
