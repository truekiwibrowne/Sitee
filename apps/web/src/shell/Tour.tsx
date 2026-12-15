import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useReducedMotion } from 'framer-motion';
import type { CharacterId, CostumeId, TourStep } from '@site-streak/shared';
import { Character } from '../ui/Brix';
import { Button } from '../ui/Button';

type Box = { top: number; left: number; width: number; height: number };
const PAD = 6; // Room around the lit-up part.

/** The step's mark on screen; of several (lunchboxes), the one nearest the middle of the screen. */
function find(target: string | null): Element | null {
  if (!target) return null;
  const middle = window.innerHeight / 2;
  const distance = (el: Element) => {
    const r = el.getBoundingClientRect();
    return Math.abs(r.top + r.height / 2 - middle);
  };
  return [...document.querySelectorAll(`[data-tour="${target}"]`)].sort((a, b) => distance(a) - distance(b))[0] ?? null;
}

function measure(el: Element | null): Box | null {
  if (!el?.isConnected) return null;
  const r = el.getBoundingClientRect();
  if (r.width === 0 && r.height === 0) return null;
  return { top: r.top - PAD, left: r.left - PAD, width: r.width + PAD * 2, height: r.height + PAD * 2 };
}

/**
 * The first-time tour (packages/shared/src/tour.ts): the screen dims, the part being explained
 * stays lit, and the person's character explains it in a speech bubble. Skip or finish both
 * call `onDone`. Escape skips.
 */
export function Tour({ steps, avatar, costume, onDone }: { steps: TourStep[]; avatar: CharacterId; costume: CostumeId | null; onDone: () => void }) {
  const [at, setAt] = useState(0);
  const [box, setBox] = useState<Box | null>(null);
  const reduce = useReducedMotion();
  const dialogRef = useRef<HTMLDivElement>(null);
  const step = steps[at]!;
  const last = at === steps.length - 1;

  // Bring the part into view (unless it's already all there), then light it up; follow it if
  // the page scrolls or the phone turns.
  useLayoutEffect(() => {
    const el = find(step.target);
    const r = el?.getBoundingClientRect();
    if (el && r && (r.top < 0 || r.bottom > window.innerHeight)) el.scrollIntoView({ block: 'center', behavior: reduce ? 'auto' : 'smooth' });
    const update = () => setBox(measure(el));
    update();
    const settle = window.setTimeout(update, reduce ? 0 : 500);
    window.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    return () => {
      window.clearTimeout(settle);
      window.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
    };
  }, [step.target, reduce]);

  useEffect(() => dialogRef.current?.querySelector<HTMLButtonElement>('[data-next]')?.focus(), [at]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onDone();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onDone]);

  // The bubble goes below a part in the top half of the screen, above one in the bottom half,
  // and in the middle when there's nothing to point at.
  const room = window.innerHeight - 240;
  const below = box ? box.top + box.height / 2 < window.innerHeight / 2 : false;
  const style = !box ? undefined : below ? { top: Math.max(12, Math.min(box.top + box.height + 12, room)) } : { bottom: Math.max(12, Math.min(window.innerHeight - box.top + 12, room)) };

  return (
    <div ref={dialogRef} className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-labelledby="tour-title" aria-describedby="tour-text">
      {box ? (
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute rounded-2xl ${reduce ? '' : 'transition-all duration-300'}`}
          style={{ ...box, boxShadow: '0 0 0 4px #FFC93C, 0 0 0 9999px rgba(36, 50, 74, 0.65)' }}
        />
      ) : (
        <div aria-hidden="true" className="absolute inset-0 bg-ink/65" />
      )}
      <div className={`absolute inset-x-0 mx-auto w-[min(400px,calc(100vw-24px))] ${box ? '' : 'top-1/2 -translate-y-1/2'}`} style={style}>
        <div className="flex items-end gap-2">
          <div className="shrink-0">
            <Character id={avatar} costume={costume} mood={last ? 'cheer' : 'idle'} size={68} />
          </div>
          <div className="flex flex-1 flex-col gap-2 rounded-card border-2 border-card-line bg-white p-4 shadow-chunky-locked">
            <div className="flex items-baseline justify-between gap-2">
              <h2 id="tour-title" className="text-lg font-black">
                {step.title}
              </h2>
              <span className="shrink-0 text-sm font-bold text-muted">
                {at + 1} of {steps.length}
              </span>
            </div>
            <p id="tour-text" className="text-[15px] leading-snug">
              {step.text}
            </p>
            <div className="flex items-center justify-end gap-2 pt-1">
              {!last && (
                <button type="button" onClick={onDone} className="mr-auto min-h-11 px-1 font-black text-muted">
                  Skip
                </button>
              )}
              {at > 0 && (
                <Button variant="ghost" caps={false} className="min-h-11 px-3" onClick={() => setAt(at - 1)}>
                  Back
                </Button>
              )}
              <Button data-next variant="yellow" caps={false} className="min-h-11 px-4" onClick={() => (last ? onDone() : setAt(at + 1))}>
                {last ? 'Let’s go!' : at === 0 ? 'Show me' : 'Next'}
              </Button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
