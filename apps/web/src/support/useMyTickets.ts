import { collection, query, where } from 'firebase/firestore';
import { paths, supportTicketSchema } from '@site-streak/shared';
import { db } from '../lib/firebase';
import { useQueryData } from '../data/useFirestore';

/** The tickets you've sent, newest first. Pass null to skip. */
export function useMyTickets(uid: string | null) {
  const { data } = useQueryData(uid ? query(collection(db, paths.supportTickets), where('uid', '==', uid)) : null, `support/${uid}`, supportTicketSchema);
  return [...data].sort((a, b) => b.createdAt.toMillis() - a.createdAt.toMillis());
}

/** A reply from the Site Streak team you haven't seen yet: the dot on the Me tab. */
export const useUnreadReply = (uid: string | null) => useMyTickets(uid).some((t) => t.unread);
