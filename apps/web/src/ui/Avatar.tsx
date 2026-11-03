import type { CharacterId, CostumeId } from '@site-streak/shared';
import { Character } from './Brix';

/** Someone's chosen character, standing still (for lists and pickers). */
export function Avatar({ id, size = 56, costume = null }: { id: CharacterId; size?: number; costume?: CostumeId | null }) {
  return <Character id={id} mood="still" size={size} costume={costume} />;
}
