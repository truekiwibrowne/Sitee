import type { CharacterId, CostumeId } from '@site-streak/shared';
import { Character } from './Brix';

/**
 * Someone's chosen character. Standing still by default (long lists stay calm and light);
 * `moving` shows its own idle move, e.g. the one picked, your own on Me, or a new prize.
 */
export function Avatar({ id, size = 56, costume = null, moving = false }: { id: CharacterId; size?: number; costume?: CostumeId | null; moving?: boolean }) {
  return <Character id={id} mood={moving ? 'idle' : 'still'} size={size} costume={costume} />;
}
