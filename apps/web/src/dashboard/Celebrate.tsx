import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import type { CharacterId, CostumeId, DashboardLive } from '@site-streak/shared';
import { Avatar } from '../ui/Avatar';
import { Confetti } from '../ui/Confetti';
import { FlameIcon } from '../foreman/StatusChips';
import { TrophyIcon } from '../ui/Icons';

// Big moments on the dashboard and office TVs: when someone reaches a streak milestone, or the
// Diamond Cup winners come in, a card pops up over the picture with confetti for a few
// seconds, one at a time. Only news cheers: what's already there when the screen opens doesn't.

type Cheer = { key: string; name: string; avatar: CharacterId; costume: CostumeId | null; kind: 'streak' | 'cup'; n: number };

const SHOW_MS = 7000;
const PLACE = ['1st', '2nd', '3rd'];

function cheersOf(live: DashboardLive): Cheer[] {
  return [
    ...live.milestones.map((m) => ({ key: `streak-${m.name}-${m.avatar}-${m.days}`, name: m.name, avatar: m.avatar, costume: m.costume, kind: 'streak' as const, n: m.days })),
    ...live.cupWinners.map((w) => ({ key: `cup-${w.week}-${w.place}-${w.name}-${w.avatar}`, name: w.name, avatar: w.avatar, costume: w.costume, kind: 'cup' as const, n: w.place })),
  ];
}

/** The cheers that are new since the last update, queued; the first update only sets what's been seen. */
function useCheerQueue(live: DashboardLive) {
  const seen = useRef<Set<string> | null>(null);
  const [queue, setQueue] = useState<Cheer[]>([]);
  useEffect(() => {
    const all = cheersOf(live);
    if (!seen.current) {
      seen.current = new Set(all.map((c) => c.key));
      return;
    }
    const fresh = all.filter((c) => !seen.current!.has(c.key));
    fresh.forEach((c) => seen.current!.add(c.key));
    if (fresh.length) setQueue((q) => [...q, ...fresh]);
  }, [live]);
  const current = queue[0] ?? null;
  useEffect(() => {
    if (!current) return;
    const id = setTimeout(() => setQueue((q) => q.slice(1)), SHOW_MS);
    return () => clearTimeout(id);
  }, [current]);
  return current;
}

export function Celebrate({ live }: { live: DashboardLive }) {
  const still = useReducedMotion() ?? false;
  const cheer = useCheerQueue(live);
  return (
    <AnimatePresence>
      {cheer && (
        <motion.div
          key={cheer.key}
          className="absolute inset-0 z-40 grid place-items-center bg-ink/35"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.3 }}
          role="status"
        >
          <Confetti />
          <motion.div
            className="flex w-[760px] items-center gap-8 rounded-[32px] border-4 border-yellow bg-white px-10 py-8 shadow-[0_10px_0_var(--color-yellow-shadow)]"
            initial={still ? false : { scale: 0.6, y: 40 }}
            animate={{ scale: 1, y: 0 }}
            exit={still ? undefined : { scale: 0.9, opacity: 0 }}
            transition={{ type: 'spring', stiffness: 260, damping: 18 }}
          >
            <motion.div
              initial={still ? false : { rotate: -12 }}
              animate={still ? undefined : { rotate: [-12, 10, -6, 0] }}
              transition={{ duration: 0.9, delay: 0.2 }}
            >
              <Avatar id={cheer.avatar} costume={cheer.costume} size={150} />
            </motion.div>
            <div className="min-w-0 flex-1">
              <p className="flex items-center gap-2 text-lg font-black tracking-widest text-muted uppercase">
                {cheer.kind === 'streak' ? <FlameIcon size={30} /> : <TrophyIcon place={cheer.n} size={30} />}
                {cheer.kind === 'streak' ? 'Streak milestone' : 'Diamond Cup'}
              </p>
              <p className="mt-1 truncate text-6xl font-black">{cheer.name}</p>
              <p className="mt-2 text-3xl font-black text-teal-shadow">
                {cheer.kind === 'streak' ? `${cheer.n} days in a row!` : `${PLACE[cheer.n - 1] ?? ''} place in the final!`}
              </p>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
