/** `dot`: something new there (a reply to a support ticket, on Me). */
export type NavTab<T extends string> = { id: T; label: string; icon: string; dot?: boolean };

/** The small coral dot on a tab with something new. Put `NewDotLabel` after the tab's name. */
export function NewDot({ className = '' }: { className?: string }) {
  return <span aria-hidden="true" className={`absolute size-2.5 rounded-full border-2 border-white bg-coral ${className}`} />;
}
/** What the dot means, for screen readers: "Me, new reply". */
export const NewDotLabel = () => <span className="sr-only">, new reply</span>;

export type ForemanTab = 'today' | 'assign' | 'progress' | 'league' | 'me';

const WORKER_TABS: NavTab<ForemanTab>[] = [
  { id: 'today', label: 'Today', icon: 'M4 11l8-7 8 7v9H4z' },
  { id: 'assign', label: 'Assign', icon: 'M9 5h6M9 3h6v4H9zM6 5H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-1M8 13l3 3 5-6' },
  { id: 'progress', label: 'Progress', icon: 'M4 20h16M6 16l4-5 3 3 5-7' },
  { id: 'league', label: 'Leaderboard', icon: 'M12 3l8 3v6c0 5-4 8-8 9-4-1-8-4-8-9V6z' },
  { id: 'me', label: 'Me', icon: 'M12 4a4 4 0 1 1 0 8 4 4 0 0 1 0-8zM4 21a8 8 0 0 1 16 0' },
];

/** The tabs for people who do the work. Assign only for roles that assign to someone (not foremen);
 * Progress (earned value) only for project and construction managers. */
export const workerTabs = (canAssign: boolean, seesProgress = false) =>
  WORKER_TABS.filter((t) => (canAssign || t.id !== 'assign') && (seesProgress || t.id !== 'progress'));

/** Bottom tab bar. Pads for the home indicator on notched phones. */
export function BottomNav<T extends string>({ tabs, active, onChange }: { tabs: NavTab<T>[]; active: T; onChange: (tab: T) => void }) {
  return (
    <nav
      className="sticky bottom-0 grid border-t-2 border-card-line bg-white px-2 pt-1.5 pb-[max(14px,env(safe-area-inset-bottom))]"
      style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }}
    >
      {tabs.map((t) => {
        const on = t.id === active;
        return (
          <button
            key={t.id}
            type="button"
            onClick={() => onChange(t.id)}
            aria-current={on ? 'page' : undefined}
            className={`flex min-h-13 flex-col items-center justify-center gap-0.5 text-xs ${on ? 'font-black text-ink' : 'font-bold text-muted'}`}
          >
            <span className="relative">
              <svg width="24" height="24" viewBox="0 0 24 24" fill={on ? '#FFC93C' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d={t.icon} />
              </svg>
              {t.dot && <NewDot className="-top-0.5 -right-1" />}
            </span>
            {t.label}
            {t.dot && <NewDotLabel />}
          </button>
        );
      })}
    </nav>
  );
}
