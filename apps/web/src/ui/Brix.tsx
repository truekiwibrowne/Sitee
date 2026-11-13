import type { ReactNode } from 'react';
import { motion, useReducedMotion, type TargetAndTransition } from 'framer-motion';
import { CHARACTER_INFO, COSTUME_INFO, type CharacterId, type CostumeId } from '@site-streak/shared';

export type BrixMood = 'idle' | 'cheer' | 'worried' | 'sleeping' | 'flip' | 'still';

// Whole-body motion for each mood.
const bodyMotion: Record<BrixMood, TargetAndTransition> = {
  // Little hops while sitting there: a bigger bounce, a small one, then a rest.
  idle: {
    y: [0, -9, 0, -4, 0, 0],
    scaleY: [1, 1.03, 0.94, 1.01, 0.98, 1],
    rotate: 0,
    transition: { duration: 2.4, times: [0, 0.18, 0.36, 0.5, 0.64, 1], ease: 'easeInOut', repeat: Infinity, repeatDelay: 0.6 },
  },
  cheer: { y: [0, -22, 0, 0], rotate: [0, -8, 6, 0], scaleY: 1, transition: { duration: 0.7, ease: 'easeOut', repeat: 1 } },
  worried: { y: 0, scaleY: 1, rotate: [0, -3, 3, -3, 0], transition: { duration: 1.2, ease: 'easeInOut', repeat: Infinity, repeatDelay: 1.5 } },
  sleeping: { y: [0, 2, 0], scaleY: [1, 0.98, 1], rotate: 0, transition: { duration: 3.5, ease: 'easeInOut', repeat: Infinity } },
  // As an avatar: no motion.
  still: { y: 0, rotate: 0, scaleY: 1 },
  // Loading screen: crouch, jump, backflip head over heels (tipping back, away from you, round
  // the side-to-side axis, not spinning flat), land with a squash.
  flip: {
    y: [0, 5, -50, -50, 0, 0],
    rotate: 0,
    rotateX: [0, 0, 70, 290, 360, 360],
    scaleY: [1, 0.84, 1.06, 1, 0.84, 1],
    transition: { duration: 1.3, times: [0, 0.14, 0.4, 0.62, 0.82, 1], ease: 'easeInOut', repeat: Infinity, repeatDelay: 0.3 },
  },
};

// The shadow stays on the ground: it only shrinks and fades while the character is in the
// air, in step with the jump above.
const shadowMotion: Partial<Record<BrixMood, TargetAndTransition>> = {
  cheer: { scaleX: [1, 0.7, 1, 1], opacity: [0.12, 0.07, 0.12, 0.12], transition: { duration: 0.7, ease: 'easeOut', repeat: 1 } },
  flip: {
    scaleX: [1, 1.08, 0.62, 0.62, 1.08, 1],
    opacity: [0.12, 0.14, 0.06, 0.06, 0.14, 0.12],
    transition: { duration: 1.3, times: [0, 0.14, 0.4, 0.62, 0.82, 1], ease: 'easeInOut', repeat: Infinity, repeatDelay: 0.3 },
  },
};

// Pupils glance around: left, right, up-right, down, then back to centre.
const lookAround: TargetAndTransition = {
  x: [0, -3, -3, 3, 3, 1.5, 0, 0],
  y: [0, 0, 0, -1.5, -1.5, 2, 0, 0],
  transition: { duration: 6, times: [0, 0.1, 0.25, 0.35, 0.5, 0.62, 0.75, 1], ease: 'easeInOut', repeat: Infinity },
};

// A quick blink every few seconds.
const blink: TargetAndTransition = {
  scaleY: [1, 1, 0.1, 1, 1],
  transition: { duration: 4.2, times: [0, 0.9, 0.93, 0.96, 1], repeat: Infinity },
};

const mouth: Record<BrixMood, { d: string; fill: string }> = {
  idle: { d: 'M50 86q10 10 20 0', fill: 'none' },
  cheer: { d: 'M46 84q14 18 28 0z', fill: '#24324A' },
  worried: { d: 'M50 92q10 -8 20 0', fill: 'none' },
  sleeping: { d: 'M54 88h12', fill: 'none' },
  flip: { d: 'M46 84q14 18 28 0z', fill: '#24324A' },
  still: { d: 'M50 86q10 10 20 0', fill: 'none' },
};

const describe: Record<BrixMood, string> = {
  idle: 'happy',
  cheer: 'cheering',
  worried: 'worried',
  sleeping: 'asleep',
  flip: 'doing flips',
  still: 'smiling',
};

const ink = '#24324A';
const line = { stroke: ink, strokeWidth: 4, strokeLinejoin: 'round' as const };

/**
 * Each character's own idle move, in place of Brix's hop (docs/PLAN.md: every character has a
 * personality). The shared face rides along; parts that move on their own are in `Body` below.
 */
const signatureIdle: Partial<Record<CharacterId, TargetAndTransition>> = {
  // Heavy and unshakeable: sits still, lifts a touch, lands with a thud (dust puffs below).
  blocx: { y: [0, 0, -4, 0.5, 0, 0], scaleY: [1, 1, 1.02, 0.9, 1, 1], rotate: 0, transition: { duration: 4, times: [0, 0.4, 0.5, 0.56, 0.66, 1], ease: 'easeInOut', repeat: Infinity } },
  // Straight and springy: sways like a board with a little boing.
  plank: { y: 0, rotate: [0, -5, 4, -2.5, 1, 0], scaleY: [1, 1.04, 0.97, 1.01, 1, 1], transition: { duration: 2.4, ease: 'easeInOut', repeat: Infinity, repeatDelay: 1.2 } },
  // Tightens loose ends: a quick twist now and then, as if a spanner turned it.
  bolt: { y: 0, scaleY: 1, rotate: [0, 0, -14, 10, 0, 0], transition: { duration: 3.5, times: [0, 0.5, 0.58, 0.66, 0.74, 1], ease: 'easeInOut', repeat: Infinity } },
  // Never stops: a steady rumble while the drum turns (stripes below).
  mixa: { y: [0, -1, 0, -1, 0], scaleY: 1, rotate: [0, 0.8, 0, -0.8, 0], transition: { duration: 0.8, ease: 'linear', repeat: Infinity } },
  // Safety first: a little wobble, like a cone nudged on site (the glint is below).
  cona: { y: 0, scaleY: 1, rotate: [0, 0, 6, -4, 2, 0], transition: { duration: 3, times: [0, 0.45, 0.55, 0.68, 0.8, 1], ease: 'easeInOut', repeat: Infinity } },
  // Gets stuck in: tips forward to scoop, holds, then back.
  digga: { y: [0, 0, 2, 2, 0, 0], scaleY: 1, rotate: [0, 0, 10, 10, -2, 0], transition: { duration: 3.2, times: [0, 0.3, 0.45, 0.65, 0.8, 1], ease: 'easeInOut', repeat: Infinity } },
  // Carries the team: rolls forward and back on its wheel.
  barrow: { x: [0, 6, 6, -6, -6, 0], y: 0, scaleY: 1, rotate: 0, transition: { duration: 3, times: [0, 0.2, 0.4, 0.6, 0.8, 1], ease: 'easeInOut', repeat: Infinity } },
  // Measures twice: steady while the tape runs out, a jolt when it snaps back.
  tapey: { y: 0, scaleY: 1, rotate: [0, 0, 0, -4, 0, 0], transition: { duration: 3.2, times: [0, 0.5, 0.74, 0.78, 0.84, 1], ease: 'easeOut', repeat: Infinity } },
  // Keeps things level: tips one way, then the other, then settles (the bubble follows).
  lev: { y: 0, scaleY: 1, rotate: [0, -4, -4, 3, 3, 0], transition: { duration: 4, times: [0, 0.15, 0.4, 0.55, 0.8, 1], ease: 'easeInOut', repeat: Infinity } },
};

/** A part that only moves while the character is idle and motion is allowed. */
function Part({ live, animate, origin = 'center', children }: { live: boolean; animate: TargetAndTransition; origin?: string; children: ReactNode }) {
  return (
    <motion.g animate={live ? animate : undefined} style={{ transformBox: 'fill-box', transformOrigin: origin }}>
      {children}
    </motion.g>
  );
}

/**
 * Each character's body and hat, drawn behind a shared face (eyes at 46/74, y 72), so every
 * character gets the same moods; `live` runs its own moving parts. Original art; see CLAUDE.md.
 */
function Body({ id, live }: { id: CharacterId; live: boolean }) {
  switch (id) {
    // A brick in a yellow hard hat.
    case 'brix':
      return (
        <>
          <rect x="22" y="44" width="76" height="62" rx="20" fill="#FF8C5A" {...line} />
          <path d="M32 97h12M76 97h12" stroke="#D9573A" strokeWidth="4" strokeLinecap="round" />
          <path d="M24 50a36 30 0 0 1 72 0z" fill="#FFC93C" {...line} />
          <rect x="14" y="46" width="92" height="10" rx="5" fill="#FFC93C" {...line} />
          <path d="M60 22v24" stroke={ink} strokeWidth="4" strokeLinecap="round" />
        </>
      );
    // A concrete block in a white hard hat; puffs of dust when it lands.
    case 'blocx': {
      const puff = (dx: number): TargetAndTransition => ({
        opacity: [0, 0, 0.7, 0],
        scale: [0.4, 0.4, 1.3, 1.8],
        x: [0, 0, dx / 2, dx],
        transition: { duration: 4, times: [0, 0.55, 0.62, 0.85], ease: 'easeOut', repeat: Infinity },
      });
      return (
        <>
          {live && (
            <>
              <Part live animate={puff(-8)}>
                <circle cx="16" cy="104" r="5" fill="#D9D4CA" />
              </Part>
              <Part live animate={puff(8)}>
                <circle cx="104" cy="104" r="5" fill="#D9D4CA" />
              </Part>
            </>
          )}
          <rect x="18" y="44" width="84" height="62" rx="12" fill="#B9C0C9" {...line} />
          <path d="M26 98h10M84 98h10M58 100h6" stroke="#8E97A3" strokeWidth="3.5" strokeLinecap="round" />
          <path d="M26 50a34 28 0 0 1 68 0z" fill="#FFFFFF" {...line} />
          <rect x="16" y="46" width="88" height="10" rx="5" fill="#FFFFFF" {...line} />
          <path d="M50 30h20" stroke="#2BB3A3" strokeWidth="5" strokeLinecap="round" />
        </>
      );
    }
    // A timber plank with grain, in an orange hard hat.
    case 'plank':
      return (
        <>
          <rect x="28" y="36" width="64" height="72" rx="10" fill="#E3B072" {...line} />
          <path d="M36 50q8 12 0 26M84 60q-6 14 2 30M58 92q6 6 14 6" fill="none" stroke="#B9824A" strokeWidth="3" strokeLinecap="round" />
          <path d="M32 40a28 22 0 0 1 56 0z" fill="#FF7A59" {...line} />
          <rect x="24" y="36" width="72" height="9" rx="4.5" fill="#FF7A59" {...line} />
        </>
      );
    // A steel hex nut in a blue hard hat; little click marks when it twists.
    case 'bolt':
      return (
        <>
          {live && (
            <Part live animate={{ opacity: [0, 0, 1, 0, 0], transition: { duration: 3.5, times: [0, 0.56, 0.6, 0.7, 1], repeat: Infinity } }}>
              <path d="M8 56l-6-4M8 64h-7M112 56l6-4M112 64h7" stroke={ink} strokeWidth="3" strokeLinecap="round" />
            </Part>
          )}
          <path d="M38 40h44l22 34-22 34H38L16 74z" fill="#AEB7C2" {...line} />
          <path d="M24 74h8M88 74h8" stroke="#8E97A3" strokeWidth="3.5" strokeLinecap="round" />
          <path d="M30 44a30 24 0 0 1 60 0z" fill="#5BA7E8" {...line} />
          <rect x="22" y="40" width="76" height="9" rx="4.5" fill="#5BA7E8" {...line} />
        </>
      );
    // A cement-mixer drum; its stripes drift round as it turns (they fade at the edges, so no
    // clipping is needed: browsers won't clip a moving part reliably).
    case 'mixa': {
      const stripe = (delay: number): TargetAndTransition => ({
        x: [-30, 30],
        opacity: [0, 0.7, 0.7, 0],
        scaleY: [0.55, 1, 1, 0.55],
        transition: { duration: 2.1, times: [0, 0.3, 0.7, 1], ease: 'linear', repeat: Infinity, delay },
      });
      return (
        <>
          <ellipse cx="60" cy="76" rx="44" ry="34" fill="#2BB3A3" {...line} />
          {live ? (
            [0, 0.7, 1.4].map((delay) => (
              <Part key={delay} live animate={stripe(delay)}>
                <path d="M54 50q14 26 0 54" fill="none" stroke="#17766C" strokeWidth="4" strokeLinecap="round" />
              </Part>
            ))
          ) : (
            <path d="M24 60q20 10 22 46M44 44q22 14 22 64M70 43q18 18 14 60" fill="none" stroke="#17766C" strokeWidth="4" strokeLinecap="round" opacity="0.7" />
          )}
          <ellipse cx="60" cy="44" rx="18" ry="7" fill="#24324A" opacity="0.75" {...line} />
        </>
      );
    }
    // A traffic cone; its reflective band catches a twinkle.
    case 'cona':
      return (
        <>
          <path d="M52 22h16l38 82H14z" fill="#FF7A59" {...line} />
          <path d="M44 42h32l4 9H40zM28 92h64l3 7H25z" fill="#FFFFFF" />
          {live && (
            <Part live animate={{ scale: [0, 0, 1, 0, 0, 1, 0], rotate: [0, 0, 45, 90, 90, 135, 180], transition: { duration: 3, times: [0, 0.3, 0.38, 0.46, 0.6, 0.68, 0.76], repeat: Infinity } }}>
              <path d="M72 40l2 5 5 2-5 2-2 5-2-5-5-2 5-2z" fill="#FFFFFF" stroke="#FFC93C" strokeWidth="1.5" strokeLinejoin="round" />
            </Part>
          )}
          <rect x="10" y="102" width="100" height="10" rx="4" fill="#E25C3B" {...line} />
        </>
      );
    // Prize characters, won in lunchboxes.
    // A digger bucket with teeth and hinge pins.
    case 'digga':
      return (
        <>
          <path d="M42 106l4 8 4-8M56 106l4 8 4-8M70 106l4 8 4-8" fill="#B9C0C9" {...line} />
          <path d="M18 42h84v38q0 26-26 26H44q-26 0-26-26z" fill="#FFC93C" {...line} />
          <path d="M18 54h84" stroke="#D69E00" strokeWidth="4" />
          <circle cx="38" cy="34" r="7" fill="#8E97A3" {...line} />
          <circle cx="82" cy="34" r="7" fill="#8E97A3" {...line} />
        </>
      );
    // A green wheelbarrow tray on its wheel, which turns as it rolls.
    case 'barrow':
      return (
        <>
          <path d="M100 52l14-10" stroke={ink} strokeWidth="5" strokeLinecap="round" />
          <Part live={live} animate={{ rotate: [0, 30, 30, -30, -30, 0], transition: { duration: 3, times: [0, 0.2, 0.4, 0.6, 0.8, 1], ease: 'easeInOut', repeat: Infinity } }}>
            <circle cx="60" cy="104" r="11" fill="#5A6478" {...line} />
            <circle cx="60" cy="97" r="2.5" fill="#FFFFFF" />
            <circle cx="60" cy="104" r="3" fill="#FFFFFF" />
          </Part>
          <path d="M12 48h96l-16 46H28z" fill="#4CB860" {...line} />
          <path d="M20 58h80" stroke="#2F8A43" strokeWidth="3.5" strokeLinecap="round" />
        </>
      );
    // A tape measure: the tape runs out and snaps back in; the button clicks.
    case 'tapey':
      return (
        <>
          <Part live={live} animate={{ x: [-14, -14, 6, 6, -14, -14], transition: { duration: 3.2, times: [0, 0.3, 0.5, 0.72, 0.78, 1], ease: 'easeInOut', repeat: Infinity } }}>
            <rect x="90" y="94" width="26" height="10" rx="2" fill="#FFF1B8" {...line} />
            <path d="M98 94v5M104 94v4M110 94v5" stroke={ink} strokeWidth="2" />
          </Part>
          <Part live={live} animate={{ y: [0, 0, 3, 0, 0], transition: { duration: 3.2, times: [0, 0.7, 0.74, 0.8, 1], repeat: Infinity } }}>
            <rect x="50" y="32" width="20" height="10" rx="4" fill="#E25C3B" {...line} />
          </Part>
          <rect x="22" y="40" width="76" height="68" rx="24" fill="#FFC93C" {...line} />
        </>
      );
    // A spirit level; its bubble drifts to the high side, then settles in the middle.
    case 'lev':
      return (
        <>
          <rect x="6" y="54" width="108" height="42" rx="8" fill="#5BA7E8" {...line} />
          <path d="M8 58h10v34H8M112 58h-10v34h10" fill="#24324A" opacity="0.65" />
          <rect x="46" y="42" width="28" height="16" rx="8" fill="#C8F2C2" {...line} />
          <Part live={live} animate={{ x: [0, 6, 6, -6, -6, 0], transition: { duration: 4, times: [0, 0.15, 0.4, 0.55, 0.8, 1], ease: 'easeInOut', repeat: Infinity } }}>
            <circle cx="60" cy="50" r="4" fill="#FFFFFF" stroke={ink} strokeWidth="2" />
          </Part>
        </>
      );
  }
}

/** Costumes, drawn over the shared face so they fit every character. */
const COSTUMES: Record<CostumeId, ReactNode> = {
  shades: (
    <>
      <path d="M26 68h8M86 68h8M58 69h4" stroke={ink} strokeWidth="3.5" strokeLinecap="round" />
      <path d="M33 64h25v7a12.5 11 0 0 1-25 0zM62 64h25v7a12.5 11 0 0 1-25 0z" fill={ink} />
      <path d="M38 67l5 0M67 67l5 0" stroke="#FFFFFF" strokeWidth="2.5" strokeLinecap="round" opacity="0.7" />
    </>
  ),
  goggles: (
    <>
      <path d="M14 72h20M86 72h20" stroke="#FF7A59" strokeWidth="5" strokeLinecap="round" />
      <rect x="32" y="60" width="56" height="24" rx="11" fill="#BDE8FF" opacity="0.55" stroke={ink} strokeWidth="3" />
      <path d="M60 61v22" stroke={ink} strokeWidth="2.5" />
    </>
  ),
  moustache: <path d="M60 81q-7-6-15-1q-6 4-11 0q3 8 13 7q8-1 13-5q5 4 13 5q10 1 13-7q-5 4-11 0q-8-5-15 1z" fill="#5A3A28" stroke={ink} strokeWidth="2" strokeLinejoin="round" />,
  bowtie: (
    <>
      <path d="M60 102l-13-8v16zM60 102l13-8v16z" fill="#E8483B" stroke={ink} strokeWidth="3" strokeLinejoin="round" />
      <circle cx="60" cy="102" r="4" fill="#E8483B" stroke={ink} strokeWidth="3" />
    </>
  ),
  dustMask: (
    <>
      <path d="M41 83L24 74M79 83l17-9" stroke={ink} strokeWidth="2.5" strokeLinecap="round" />
      <path d="M40 80q20-7 40 0v9q-20 15-40 0z" fill="#FFFFFF" stroke={ink} strokeWidth="3" strokeLinejoin="round" />
      <path d="M50 86h20" stroke="#B9C0C9" strokeWidth="2.5" strokeLinecap="round" />
    </>
  ),
};

const describeCharacter = (id: CharacterId, costume: CostumeId | null) =>
  costume ? `${CHARACTER_INFO[id].name} in ${COSTUME_INFO[costume].name.toLowerCase()}` : CHARACTER_INFO[id].name;

/** A character from the cast, with moods. People's chosen character guides them on Today. */
export function Character({ id = 'brix', mood = 'idle', size = 92, costume = null }: { id?: CharacterId; mood?: BrixMood; size?: number; costume?: CostumeId | null }) {
  const still = useReducedMotion() ?? false;
  const m = mouth[mood];
  const eyesOpen = mood !== 'sleeping';
  const lively = !still && (mood === 'idle' || mood === 'worried');
  // Idle: each character's own move (Brix hops). Other moods are shared.
  const motionFor = mood === 'idle' ? (signatureIdle[id] ?? bodyMotion.idle) : bodyMotion[mood];

  return (
    // The shadow is drawn apart from the body, so it stays on the ground when the body jumps and flips.
    <span className="relative inline-block shrink-0 leading-none" style={{ width: size, height: size }}>
      <motion.svg
        key={`shadow-${id}-${mood}`}
        width={size}
        height={size}
        viewBox="0 0 120 120"
        aria-hidden="true"
        className="absolute inset-0"
        animate={still ? undefined : shadowMotion[mood]}
        style={{ transformOrigin: '50% 94%', opacity: 0.12, overflow: 'visible' }}
      >
        <ellipse cx="60" cy="113" rx="32" ry="5" fill={ink} />
      </motion.svg>
      <motion.svg
      key={`${id}-${mood}`}
      width={size}
      height={size}
      viewBox="0 0 120 120"
      role="img"
      aria-label={`${describeCharacter(id, costume)}, ${describe[mood]}`}
      className="relative block"
      animate={still ? undefined : motionFor}
      // A flip turns about the middle of the body, with a fixed depth so it reads as 3D.
      style={
        mood === 'flip'
          ? { transformOrigin: '50% 55%', transformPerspective: 500, overflow: 'visible' }
          : { transformOrigin: '50% 90%', overflow: 'visible' }
      }
    >
      <Body id={id} live={!still && mood === 'idle'} />
      {eyesOpen ? (
        <motion.g animate={lively ? blink : undefined} style={{ transformBox: 'fill-box', transformOrigin: 'center' }}>
          <circle cx="46" cy="72" r="9" fill="#FFFFFF" stroke={ink} strokeWidth="3" />
          <circle cx="74" cy="72" r="9" fill="#FFFFFF" stroke={ink} strokeWidth="3" />
          <motion.g animate={lively ? lookAround : undefined}>
            <circle cx="47" cy="73" r="4.5" fill={ink} />
            <circle cx="75" cy="73" r="4.5" fill={ink} />
          </motion.g>
        </motion.g>
      ) : (
        <path d="M38 73q8 6 16 0M66 73q8 6 16 0" fill="none" stroke={ink} strokeWidth="3.5" strokeLinecap="round" />
      )}
      {mood === 'worried' && (
        // Inner ends raised: worried, not cross.
        <path d="M36 63l12 -4M84 63l-12 -4" stroke={ink} strokeWidth="3.5" strokeLinecap="round" />
      )}
      <circle cx="35" cy="87" r="5" fill="#FF5D7A" opacity="0.35" />
      <circle cx="85" cy="87" r="5" fill="#FF5D7A" opacity="0.35" />
      <path d={m.d} fill={m.fill} stroke={ink} strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
      {costume && COSTUMES[costume]}
      </motion.svg>
    </span>
  );
}

/** Brix, the brand mascot: the loading and sign-in screens use him whatever people pick. */
export function Brix(props: { mood?: BrixMood; size?: number }) {
  return <Character id="brix" {...props} />;
}
