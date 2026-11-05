// Small pictures used in place of emoji, drawn in the app's own style: a flat fill with a
// darker outline in the same colour family, rounded joins, like the flame and gem in
// StatusChips. Decorative unless given a label.

type IconProps = { size?: number; className?: string; label?: string };

const a11y = (label?: string) => (label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true as const });

/** A review star, filled (yellow) or not (locked grey). */
export function StarIcon({ size = 24, filled = true, className = '', label }: IconProps & { filled?: boolean }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      className={`shrink-0 ${className}`}
      fill={filled ? '#FFC93C' : '#E6E1D6'}
      stroke={filled ? '#D69E00' : '#C9C2B3'}
      strokeWidth="2"
      strokeLinejoin="round"
      {...a11y(label)}
    >
      <path d="M12 2.8l2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 16.6l-5.4 2.9 1.1-6.1-4.5-4.2 6.1-.8z" />
    </svg>
  );
}

/** A padlock: something still to win. */
export function LockIcon({ size = 16, className = '', label }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={`inline-block shrink-0 align-[-2px] ${className}`} strokeLinejoin="round" {...a11y(label)}>
      <path d="M8 11V8a4 4 0 0 1 8 0v3" fill="none" stroke="#7A7364" strokeWidth="2.5" strokeLinecap="round" />
      <rect x="5" y="10.5" width="14" height="10.5" rx="3" fill="#E6E1D6" stroke="#7A7364" strokeWidth="2" />
      <circle cx="12" cy="15.5" r="1.6" fill="#7A7364" />
    </svg>
  );
}

/** A tick in a teal circle: done. */
export function CheckIcon({ size = 16, className = '', label }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={`inline-block shrink-0 align-[-3px] ${className}`} {...a11y(label)}>
      <circle cx="12" cy="12" r="10" fill="#2BB3A3" stroke="#17766C" strokeWidth="2" />
      <path d="M7.5 12.5l3 3 6-6.5" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** A chunky arrowhead pointing right, or down when `open`. */
export function ChevronIcon({ size = 20, open = false, className = '' }: Omit<IconProps, 'label'> & { open?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" className={`shrink-0 transition-transform ${open ? 'rotate-90' : ''} ${className}`}>
      <path d="M9 5l7 7-7 7" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** Three bars on a baseline: the company dashboard. */
export function ChartIcon({ size = 28, className = '', label }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={`shrink-0 ${className}`} strokeLinejoin="round" {...a11y(label)}>
      <rect x="3.5" y="12" width="4.5" height="8" rx="1.5" fill="#2BB3A3" stroke="#17766C" strokeWidth="1.6" />
      <rect x="9.75" y="7" width="4.5" height="13" rx="1.5" fill="#FF7A59" stroke="#C2410C" strokeWidth="1.6" />
      <rect x="16" y="3.5" width="4.5" height="16.5" rx="1.5" fill="#8EC9F2" stroke="#4F93C4" strokeWidth="1.6" />
      <path d="M2.5 21h19" stroke="#24324A" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

/** Four corners pointing out: fill the screen. */
export function FullScreenIcon({ size = 18, className = '' }: Omit<IconProps, 'label'>) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" className={`shrink-0 ${className}`} fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" />
    </svg>
  );
}

const PLACE_COLOUR: Record<number, { fill: string; stroke: string }> = {
  1: { fill: '#FFC93C', stroke: '#D69E00' },
  2: { fill: '#D7DEE8', stroke: '#6B7A90' },
  3: { fill: '#E3A268', stroke: '#9A5B26' },
};

/** A trophy cup in gold, silver or bronze for 1st, 2nd or 3rd. */
export function TrophyIcon({ place = 1, size = 40, className = '', label }: IconProps & { place?: number }) {
  const { fill, stroke } = PLACE_COLOUR[place] ?? PLACE_COLOUR[1]!;
  return (
    <svg className={`shrink-0 ${className}`} width={size} height={size} viewBox="0 0 24 24" fill={fill} stroke={stroke} strokeWidth="1.8" strokeLinejoin="round" {...a11y(label)}>
      <path d="M7 3h10v5a5 5 0 0 1-10 0z" />
      <path d="M7 5H4v1a3 3 0 0 0 3 3M17 5h3v1a3 3 0 0 1-3 3" fill="none" />
      <path d="M10 13h4l-.5 4h-3z" />
      <path d="M8 21v-1.5A1.5 1.5 0 0 1 9.5 18h5a1.5 1.5 0 0 1 1.5 1.5V21z" />
    </svg>
  );
}
