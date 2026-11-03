// The cast. Brix is the brand mascot; everyone picks a character as their avatar, and
// it guides them on their Today screen. Add new characters here, draw them in
// apps/web/src/ui/Brix.tsx (BODIES), and add the id to the avatar rule in firestore.rules.

/** Everyone can pick these. */
export const FREE_CHARACTERS = ['brix', 'blocx', 'plank', 'bolt', 'mixa', 'cona'] as const;
/** Won in lunchboxes. */
export const PRIZE_CHARACTERS = ['digga', 'barrow', 'tapey', 'lev'] as const;
export const CHARACTERS = [...FREE_CHARACTERS, ...PRIZE_CHARACTERS] as const;
export type CharacterId = (typeof CHARACTERS)[number];
export type PrizeCharacterId = (typeof PRIZE_CHARACTERS)[number];

export const CHARACTER_INFO: Record<CharacterId, { name: string; blurb: string }> = {
  brix: { name: 'Brix', blurb: 'A brick in a hard hat. Never misses a report.' },
  blocx: { name: 'Blocx', blurb: 'A concrete block. Solid, steady, unshakeable.' },
  plank: { name: 'Plank', blurb: 'A timber board. Straight, true and level-headed.' },
  bolt: { name: 'Bolt', blurb: 'A steel nut. Tightens up every loose end.' },
  mixa: { name: 'Mixa', blurb: 'A cement mixer. Always turning, never stops.' },
  cona: { name: 'Cona', blurb: 'A traffic cone. Keeps everyone safe.' },
  digga: { name: 'Digga', blurb: 'A digger bucket. Gets stuck in first thing.' },
  barrow: { name: 'Barrow', blurb: 'A wheelbarrow. Carries the team.' },
  tapey: { name: 'Tapey', blurb: 'A tape measure. Measures twice, cuts once.' },
  lev: { name: 'Lev', blurb: 'A spirit level. Keeps everything on the level.' },
};

/** Costumes any character can wear, won in lunchboxes. Drawn in apps/web/src/ui/Brix.tsx (COSTUMES). */
export const COSTUMES = ['shades', 'goggles', 'moustache', 'bowtie', 'dustMask'] as const;
export type CostumeId = (typeof COSTUMES)[number];

export const COSTUME_INFO: Record<CostumeId, { name: string }> = {
  shades: { name: 'Shades' },
  goggles: { name: 'Safety goggles' },
  moustache: { name: 'Moustache' },
  bowtie: { name: 'Bow tie' },
  dustMask: { name: 'Dust mask' },
};
