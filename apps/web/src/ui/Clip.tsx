// Clip the clipboard: the character for company admins who don't do site work themselves (they
// have no path, so no lunchboxes or prizes). Original art in the cast's style: the same face as
// every character (eyes at 46/74, y 72), on a clipboard with a white hard hat and a pencil
// tucked behind it. Admins with a work role use their own work character instead.

const ink = '#24324A';

export function Clip({ size = 56 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 120 120" role="img" aria-label="Clip the clipboard, smiling" className="block shrink-0" style={{ overflow: 'visible' }}>
      <ellipse cx="60" cy="113" rx="32" ry="5" fill={ink} opacity="0.12" />
      {/* The pencil behind its ear: an outline stroke under a yellow one, with a pink rubber. */}
      <path d="M78 52L104 20" stroke={ink} strokeWidth="15" strokeLinecap="round" />
      <path d="M78 52L104 20" stroke="#FFC93C" strokeWidth="8" strokeLinecap="round" />
      <path d="M100.5 24.5L104 20" stroke="#FF9AA8" strokeWidth="8" strokeLinecap="round" />
      <path d="M95 31l3 3" stroke={ink} strokeWidth="3" strokeLinecap="round" />
      {/* The board and its sheet of paper. */}
      <rect x="22" y="32" width="76" height="78" rx="10" fill="#C98B4E" stroke={ink} strokeWidth="4" />
      <rect x="31" y="42" width="58" height="60" rx="4" fill="#FFFFFF" stroke={ink} strokeWidth="3" />
      <path d="M40 52h40" stroke="#B9C0C9" strokeWidth="3" strokeLinecap="round" />
      {/* The clip, and a white hard hat on top. */}
      <rect x="44" y="26" width="32" height="16" rx="5" fill="#B9C0C9" stroke={ink} strokeWidth="4" />
      <circle cx="60" cy="33" r="3" fill={ink} />
      <path d="M43 25a17 14 0 0 1 34 0z" fill="#FFFFFF" stroke={ink} strokeWidth="4" strokeLinejoin="round" />
      <path d="M60 12v12" stroke={ink} strokeWidth="3" strokeLinecap="round" />
      <rect x="37" y="23" width="46" height="6" rx="3" fill="#FFFFFF" stroke={ink} strokeWidth="4" />
      {/* The shared face. */}
      <circle cx="46" cy="72" r="9" fill="#FFFFFF" stroke={ink} strokeWidth="3" />
      <circle cx="74" cy="72" r="9" fill="#FFFFFF" stroke={ink} strokeWidth="3" />
      <circle cx="47" cy="73" r="4.5" fill={ink} />
      <circle cx="75" cy="73" r="4.5" fill={ink} />
      <circle cx="37" cy="87" r="5" fill="#FF5D7A" opacity="0.35" />
      <circle cx="83" cy="87" r="5" fill="#FF5D7A" opacity="0.35" />
      <path d="M50 86q10 10 20 0" fill="none" stroke={ink} strokeWidth="4" strokeLinecap="round" />
    </svg>
  );
}
