import { CHARACTER_INFO, COSTUME_INFO, type CharacterId, type OpenedLunchbox } from '@site-streak/shared';
import { Avatar } from '../ui/Avatar';
import { Button } from '../ui/Button';
import { Confetti } from '../ui/Confetti';
import { OpenLunchbox, TIER_COLOUR, TIER_NAME } from './Lunchbox';

/** What came out of a lunchbox: the tier, the XP and any prize. */
export function LunchboxReveal({ reward, avatar, onClose }: { reward: OpenedLunchbox; avatar: CharacterId; onClose: () => void }) {
  const bonus = reward.bonus;
  return (
    <div role="dialog" aria-modal="true" aria-label="Lunchbox opened" className="fixed inset-0 z-30 flex items-center justify-center bg-ink/40 px-6">
      <Confetti />
      <div className="flex w-full max-w-[340px] animate-pop flex-col items-center gap-3 rounded-card border-2 border-card-line bg-white p-5 text-center">
        <div className="scale-150 py-3">
          <OpenLunchbox tin={TIER_COLOUR[reward.tier]} />
        </div>
        <h2 className="text-2xl font-black">{TIER_NAME[reward.tier]} lunchbox!</h2>
        <p className="rounded-full bg-teal px-4 py-1.5 text-lg font-black text-white shadow-[0_3px_0_var(--color-teal-shadow)]">+{reward.xp} XP</p>
        {bonus?.kind === 'freeze' && <p className="font-bold">And a rain day: a day you miss won’t break your streak.</p>}
        {bonus?.kind === 'character' && (
          <>
            <Avatar id={bonus.id} size={96} moving />
            <p className="font-bold">
              New character: {CHARACTER_INFO[bonus.id].name}! {CHARACTER_INFO[bonus.id].blurb} Pick it on Me.
            </p>
          </>
        )}
        {bonus?.kind === 'costume' && (
          <>
            <Avatar id={avatar} size={96} costume={bonus.id} moving />
            <p className="font-bold">New costume: {COSTUME_INFO[bonus.id].name}! Wear it from Me.</p>
          </>
        )}
        {!bonus && <p className="text-muted">{reward.tier === 'gold' ? 'Finished early: nice one.' : 'Finish sooner after the break for a gold box.'}</p>}
        <Button className="w-full" onClick={onClose}>
          Nice!
        </Button>
      </div>
    </div>
  );
}
