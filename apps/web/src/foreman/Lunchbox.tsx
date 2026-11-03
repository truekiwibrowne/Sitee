import { CHARACTER_INFO, COSTUME_INFO, type LunchboxBonus, type LunchboxState, type LunchboxTier, type OpenedLunchbox } from '@site-streak/shared';

function ClosedLunchbox({ wiggle }: { wiggle: boolean }) {
  return (
    <svg className={wiggle ? 'animate-wiggle origin-[50%_85%]' : ''} width="60" height="56" viewBox="0 0 60 56" aria-hidden="true">
      {/* Handle, lid and tin. */}
      <path d="M22 18v-6a3 3 0 0 1 3-3h10a3 3 0 0 1 3 3v6" fill="none" stroke="#24324A" strokeWidth="3" strokeLinecap="round" />
      <rect x="6" y="18" width="48" height="12" rx="5" fill="#FF7A59" stroke="#24324A" strokeWidth="3" />
      <rect x="8" y="28" width="44" height="22" rx="5" fill="#2BB3A3" stroke="#24324A" strokeWidth="3" />
      <rect x="25" y="25" width="10" height="8" rx="2" fill="#FFC93C" stroke="#24324A" strokeWidth="2.5" />
    </svg>
  );
}

export function OpenLunchbox({ tin = '#2BB3A3' }: { tin?: string }) {
  return (
    <svg className="animate-pop" width="60" height="56" viewBox="0 0 60 56" aria-hidden="true">
      <circle cx="30" cy="20" r="13" fill="#FFC93C" opacity="0.45" />
      {/* Lid flipped back, sandwich and apple inside. */}
      <path d="M8 26l4-16h36l4 16z" fill="#FF7A59" stroke="#24324A" strokeWidth="3" strokeLinejoin="round" />
      <path d="M17 30l9-9 9 9z" fill="#F6D7A7" stroke="#24324A" strokeWidth="2.5" strokeLinejoin="round" />
      <circle cx="41" cy="27" r="4.5" fill="#E8483B" stroke="#24324A" strokeWidth="2.5" />
      <rect x="8" y="28" width="44" height="22" rx="5" fill={tin} stroke="#24324A" strokeWidth="3" />
    </svg>
  );
}

/** Tin colour of an opened box by tier. */
export const TIER_COLOUR: Record<LunchboxTier, string> = { gold: '#FFC93C', silver: '#C9D1DA', bronze: '#D98C4A' };
export const TIER_NAME: Record<LunchboxTier, string> = { gold: 'Gold', silver: 'Silver', bronze: 'Bronze' };

export function bonusLabel(bonus: LunchboxBonus): string {
  if (bonus.kind === 'freeze') return 'a streak freeze';
  if (bonus.kind === 'character') return `${CHARACTER_INFO[bonus.id].name}, a new character`;
  return `${COSTUME_INFO[bonus.id].name.toLowerCase()} for your character`;
}

type Props = {
  box: 1 | 2;
  state: LunchboxState;
  /** Tasks before this box still to do (earlier days included). */
  left: number;
  opened: OpenedLunchbox | null;
  opening: boolean;
  offset: number;
  onOpen: () => void;
};

/** A lunchbox on the path. It opens once every task before it is done; better box, sooner finished. */
export function Lunchbox({ box, state, left, opened, opening, offset, onOpen }: Props) {
  const title = box === 1 ? 'Lunchbox' : 'Knock-off lunchbox';

  let art;
  let line;
  if (opened) {
    art = <OpenLunchbox tin={TIER_COLOUR[opened.tier]} />;
    line = (
      <span className="text-[13px] font-bold text-teal-shadow">
        {TIER_NAME[opened.tier]} · +{opened.xp} XP{opened.bonus ? ` and ${bonusLabel(opened.bonus)}` : ''}
      </span>
    );
  } else if (state === 'ready') {
    art = (
      <button type="button" onClick={onOpen} disabled={opening} aria-label={`Open your ${title.toLowerCase()}`} className="press flex h-16 w-[68px] items-center justify-center">
        <ClosedLunchbox wiggle={!opening} />
      </button>
    );
    line = <span className="text-[13px] font-bold text-coral-shadow">{opening ? 'Opening…' : 'Ready! Tap to open'}</span>;
  } else {
    art = (
      <div className={state === 'locked' ? 'opacity-55' : 'opacity-30 grayscale'}>
        <ClosedLunchbox wiggle={false} />
      </div>
    );
    line = (
      <span className="text-[13px] font-bold text-muted">
        {state === 'missed'
          ? 'Missed: a task before it was done late'
          : state === 'upcoming'
            ? 'Coming up'
            : `${left} ${left === 1 ? 'task' : 'tasks'} to go · ${box === 1 ? 'done by lunch for gold' : 'done by knock-off for gold'}`}
      </span>
    );
  }

  return (
    <div className="flex items-center gap-3.5" style={{ paddingLeft: offset }}>
      <div className="flex h-16 w-[68px] shrink-0 items-center justify-center">{art}</div>
      <div className="flex flex-col">
        <span className={`text-[17px] font-extrabold ${state === 'missed' || state === 'upcoming' ? 'text-muted' : ''}`}>{title}</span>
        {line}
      </div>
    </div>
  );
}
