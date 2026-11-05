import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';

// The TV picture: a fixed 16:9 canvas (STAGE_W × STAGE_H) scaled to fit whatever screen it's
// on, with cream bars at the sides or top if the screen isn't 16:9. Everything inside is laid
// out once, in canvas pixels, so it looks the same on a laptop, a 1080p TV or a 4K one.

export const STAGE_W = 1600;
export const STAGE_H = 900;

export function Stage({ children, className = '' }: { children: ReactNode; className?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0);

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const fit = () => setScale(Math.min(el.clientWidth / STAGE_W, el.clientHeight / STAGE_H));
    fit();
    const watcher = new ResizeObserver(fit);
    watcher.observe(el);
    return () => watcher.disconnect();
  }, []);

  return (
    <div ref={box} className={`relative grid min-h-0 place-items-center overflow-hidden ${className}`}>
      <div
        className="relative shrink-0"
        style={{ width: STAGE_W * scale, height: STAGE_H * scale, visibility: scale ? 'visible' : 'hidden' }}
      >
        <div className="absolute top-0 left-0 origin-top-left" style={{ width: STAGE_W, height: STAGE_H, transform: `scale(${scale})` }}>
          {children}
        </div>
      </div>
    </div>
  );
}

/** Lays `children` out in a box `zoom` times smaller, then enlarges it to fill: bigger everything, for slides. */
export function Zoomed({ zoom, children }: { zoom: number; children: ReactNode }) {
  return (
    <div className="relative h-full w-full overflow-hidden">
      <div className="absolute top-0 left-0 flex origin-top-left flex-col" style={{ width: `${100 / zoom}%`, height: `${100 / zoom}%`, transform: `scale(${zoom})` }}>
        {children}
      </div>
    </div>
  );
}
