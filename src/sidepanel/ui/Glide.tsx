import { useLayoutEffect, useRef } from 'react';
import type { ReactNode } from 'react';

const MOVE: KeyframeAnimationOptions = { duration: 260, easing: 'cubic-bezier(0.2, 0.7, 0.2, 1)' };

/**
 * A column whose children slide to their new place when one above them appears, leaves or
 * changes height, instead of jumping. New children fade in (panel.css).
 */
export function Glide({ className, children }: { className?: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const column = ref.current;
    if (!column || typeof ResizeObserver === 'undefined') return;
    const still = window.matchMedia('(prefers-reduced-motion: reduce)');
    let tops = new Map<HTMLElement, number>();
    let width = 0;

    // Runs after layout and before paint, so the old position is never seen to jump.
    const observer = new ResizeObserver(() => {
      const resized = column.clientWidth !== width;
      width = column.clientWidth;
      const next = new Map<HTMLElement, number>();
      for (const child of Array.from(column.children) as HTMLElement[]) {
        const top = child.offsetTop;
        next.set(child, top);
        const before = tops.get(child);
        if (before === undefined || before === top || resized || still.matches) continue;
        // A child already on its way continues from where it is.
        const underway = new DOMMatrix(getComputedStyle(child).transform).m42;
        child.getAnimations().filter((a) => a.id === 'glide').forEach((a) => a.cancel());
        child.animate([{ transform: `translateY(${before - top + underway}px)` }, { transform: 'none' }], { ...MOVE, id: 'glide' });
      }
      tops = next;
    });
    observer.observe(column);
    return () => observer.disconnect();
  }, []);

  return <div ref={ref} className={className ? `glide ${className}` : 'glide'}>{children}</div>;
}
