import { TIER_LABEL, type LeagueTier } from '@site-streak/shared';

const chip = 'flex min-h-11 items-center gap-1.5 rounded-full border-2 border-card-line bg-white px-3 py-1.5 text-base font-black';

const TIER_COLOUR: Record<LeagueTier, { fill: string; stroke: string }> = {
  bronze: { fill: '#E3A268', stroke: '#9A5B26' },
  silver: { fill: '#D7DEE8', stroke: '#6B7A90' },
  gold: { fill: '#FFC93C', stroke: '#D69E00' },
  diamond: { fill: '#8EE3F5', stroke: '#2B8FB3' },
};

/** The league badge, in the tier's colour. */
export function TierShield({ tier, size = 20 }: { tier: LeagueTier; size?: number }) {
  const { fill, stroke } = TIER_COLOUR[tier];
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill={fill} stroke={stroke} strokeWidth="2" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 3l8 3v6c0 5-4 8-8 9-4-1-8-4-8-9V6z" />
    </svg>
  );
}

export function FlameIcon({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="#FF7A59" stroke="#C2410C" strokeWidth="2" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 3c1 3 4 5 4 9a4 4 0 0 1-8 0c0-2 1-3 2-4 0 2 1 3 2 3 0-3-1-5 0-8z" />
    </svg>
  );
}

export function GemIcon({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="#2BB3A3" stroke="#17766C" strokeWidth="2" strokeLinejoin="round" aria-hidden="true">
      <path d="M6 3h12l4 6-10 12L2 9z" />
    </svg>
  );
}

/** Streak, XP and league at the top of Today. Each opens its own screen. */
export function StatusChips(props: {
  streak: number;
  xp: number;
  tier: LeagueTier;
  rank: number | null;
  onStreak: () => void;
  onXp: () => void;
  onLeague: () => void;
}) {
  const { streak, xp, tier, rank, onStreak, onXp, onLeague } = props;
  return (
    <div className="flex justify-between gap-2">
      <button type="button" data-tour="streak" onClick={onStreak} className={`${chip} text-coral-shadow`} aria-label={`${streak}-day streak. Open streak`}>
        <FlameIcon />
        {streak}
      </button>
      <button type="button" data-tour="xp" onClick={onXp} className={`${chip} text-teal-shadow`} aria-label={`${xp} XP. Open XP`}>
        <GemIcon />
        {xp.toLocaleString('en-US')}
      </button>
      <button type="button" data-tour="league" onClick={onLeague} className={`${chip} text-ink`} aria-label={`${TIER_LABEL[tier]} leaderboard${rank ? `, rank ${rank}` : ''}. Open leaderboard`}>
        <TierShield tier={tier} />
        {TIER_LABEL[tier]}
        {rank ? ` #${rank}` : ''}
      </button>
    </div>
  );
}
