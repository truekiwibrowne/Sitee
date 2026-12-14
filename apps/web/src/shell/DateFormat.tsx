import { useEffect, useRef } from 'react';
import { doc, updateDoc } from 'firebase/firestore';
import { dateOrderFor, numericDate, paths, userSchema, type DateOrder } from '@site-streak/shared';
import { db } from '../lib/firebase';
import { dateOrder, setDateOrder, useDateOrder } from '../lib/dates';
import { useDocData } from '../data/useFirestore';
import { ipCountry } from '../support/deviceCheckIn';

// Each person's date format: day first (14/12/2026) or month first (12/14/2026). The first time
// they open the app it's set from the country they're in (the IP address's country, looked up by
// the deviceCountry function and not kept), else the phone's language; they can change it on Me.

/** Keeps lib/dates in step with the person's user doc, and sets it the first time. */
export function DateOrderSync({ orgId, uid }: { orgId: string; uid: string }) {
  const { data: me } = useDocData(`${paths.users(orgId)}/${uid}`, userSchema);
  const settingUp = useRef(false);
  useEffect(() => {
    if (!me) return;
    if (me.dateOrder) {
      setDateOrder(me.dateOrder);
      return;
    }
    if (settingUp.current) return;
    settingUp.current = true;
    void ipCountry().then((country) => {
      const order = dateOrderFor(country, navigator.language);
      setDateOrder(order);
      return updateDoc(doc(db, paths.users(orgId), uid), { dateOrder: order }).catch(() => undefined); // Offline: next time.
    });
  }, [me, orgId, uid]);
  return null;
}

const EXAMPLE = '2026-12-14';

/** On Me (and Settings for admins): pick day or month first. */
export function DateFormatSetting({ orgId, uid }: { orgId: string; uid: string }) {
  const current = useDateOrder();
  const choose = (order: DateOrder) => {
    if (order === dateOrder()) return;
    setDateOrder(order);
    void updateDoc(doc(db, paths.users(orgId), uid), { dateOrder: order }).catch(console.error);
  };
  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-lg font-black">Dates</h2>
      <div role="radiogroup" aria-label="Date format" className="grid grid-cols-2 gap-1 rounded-btn border-2 border-card-line bg-white p-1">
        {(
          [
            ['dmy', 'Day first'],
            ['mdy', 'Month first'],
          ] as const
        ).map(([order, label]) => (
          <button
            key={order}
            type="button"
            role="radio"
            aria-checked={current === order}
            onClick={() => choose(order)}
            className={`flex min-h-11 flex-col items-center justify-center rounded-[10px] py-1 ${current === order ? 'bg-ink text-white' : 'text-muted'}`}
          >
            <span className="text-sm font-black">{numericDate(EXAMPLE, order)}</span>
            <span className="text-xs font-bold">{label}</span>
          </button>
        ))}
      </div>
    </section>
  );
}
