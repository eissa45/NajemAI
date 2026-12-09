import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import type { SceneKey } from './scenes';

/**
 * One page of the desert day on the home page: a full screen (or taller) over its own picture.
 * `side` is the short text beside the picture's subject; `children` is wider content under it.
 * deep (0..1) lays more tint over the whole picture, for pages that carry cards or tables.
 */
export function ScenePage({
  id,
  scene,
  name,
  time,
  deep = 0,
  label,
  side,
  children,
}: {
  id: string;
  scene: SceneKey;
  name: string;
  time: string;
  deep?: number;
  label?: string;
  side?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <section id={id} data-scene={scene} data-name={name} data-time={time} data-deep={deep} aria-label={label ?? name} className="desert-page">
      <div className="desert-in">
        {side && <div className={cn('desert-side', children && 'lg:flex lg:min-h-[58svh] lg:flex-col lg:justify-center')}>{side}</div>}
        {children}
      </div>
    </section>
  );
}

/** For a page that is one scene from top to bottom (plans, privacy): names its picture, takes no room. */
export function SceneBackdrop({ scene, deep = 1 }: { scene: SceneKey; deep?: number }) {
  return <span data-scene={scene} data-deep={deep} hidden />;
}
