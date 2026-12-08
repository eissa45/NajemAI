'use client';

import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { buildLayout, type HeroLayout } from './layout';
import type { Anchor, SceneHandle } from './scene';

/**
 * The one 3D place behind the public website. It is created once in the site layout and
 * stays mounted while the visitor moves between pages, so a change of page is a move of
 * the camera inside the same place. The home page drives it with its scroll (HeroJourney);
 * every other page holds one shot of it (WorldShot). With reduced motion, or without
 * WebGL, nothing is drawn and the pages stand on the plain background.
 */

type Mode = 'loading' | 'live' | 'static';
type Listener = (progress: number, anchors: Anchor[]) => void;

export type World = {
  mode: Mode;
  layout: HeroLayout;
  /** `glide` travels there slowly, as a move between pages. */
  setProgress(progress: number, glide?: boolean): void;
  setActive(active: boolean): void;
  /** A shade over the scene, for pages whose words sit on top of it. */
  setQuiet(quiet: boolean): void;
  /** Moves the scene up with the page, in pixels (zero or negative). */
  setOffset(pixels: number): void;
  /** Called after every frame with the eased progress and each tower's place on screen. */
  subscribe(listener: Listener): () => void;
};

const WorldContext = createContext<World | null>(null);

export function useWorld(): World {
  const world = useContext(WorldContext);
  if (!world) throw new Error('useWorld needs a WorldProvider above it');
  return world;
}

type Props = {
  /** Agents in each company, in catalog order: one tower each. */
  counts: number[];
  /** English: the place is mirrored so words still start on the reading side. */
  leftToRight?: boolean;
  children: ReactNode;
};

export function WorldProvider({ counts, leftToRight = false, children }: Props) {
  const key = counts.join(',');
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` stands for the counts
  const layout = useMemo(() => buildLayout(counts, leftToRight), [key, leftToRight]);
  const root = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const handle = useRef<SceneHandle | null>(null);
  const listeners = useRef(new Set<Listener>());
  const wanted = useRef({ progress: 0, active: true });
  const [mode, setMode] = useState<Mode>('loading');

  useEffect(() => {
    const surface = canvas.current;
    if (!surface) return;

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (reduced.matches) {
      setMode('static');
      const onChange = () => window.location.reload();
      reduced.addEventListener('change', onChange);
      return () => reduced.removeEventListener('change', onChange);
    }

    let cancelled = false;
    const onResize = () => handle.current?.resize();
    const onPointer = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse') return;
      handle.current?.setPointer((event.clientX / window.innerWidth) * 2 - 1, (event.clientY / window.innerHeight) * 2 - 1);
    };
    // A hidden tab draws nothing.
    const onVisibility = () => handle.current?.setActive(wanted.current.active && !document.hidden);
    window.addEventListener('resize', onResize);
    window.addEventListener('pointermove', onPointer, { passive: true });
    document.addEventListener('visibilitychange', onVisibility);

    import('./scene')
      .then(({ createScene }) => {
        if (cancelled) return;
        const scene = createScene(surface, {
          layout,
          mirror: leftToRight,
          onFrame: (progress, anchors) => listeners.current.forEach(listener => listener(progress, anchors)),
          onFirstFrame: () => setMode('live'),
        });
        scene.setProgress(wanted.current.progress);
        scene.setActive(wanted.current.active);
        handle.current = scene;
      })
      .catch(() => {
        // No WebGL, or the scene could not start: the pages keep their plain background.
        if (!cancelled) setMode('static');
      });

    return () => {
      cancelled = true;
      window.removeEventListener('resize', onResize);
      window.removeEventListener('pointermove', onPointer);
      document.removeEventListener('visibilitychange', onVisibility);
      handle.current?.dispose();
      handle.current = null;
    };
  }, [layout, leftToRight]);

  // The functions keep their identity for the life of the provider; only `mode` changes.
  const controls = useMemo(
    () => ({
      setProgress(progress: number, glide = false) {
        wanted.current.progress = progress;
        handle.current?.setProgress(progress, glide);
      },
      setActive(active: boolean) {
        wanted.current.active = active;
        handle.current?.setActive(active && !document.hidden);
      },
      setQuiet(quiet: boolean) {
        if (!root.current) return;
        if (quiet) root.current.dataset.quiet = '';
        else delete root.current.dataset.quiet;
      },
      setOffset(pixels: number) {
        if (root.current) root.current.style.transform = pixels ? `translate3d(0, ${pixels.toFixed(1)}px, 0)` : '';
      },
      subscribe(listener: Listener) {
        listeners.current.add(listener);
        return () => {
          listeners.current.delete(listener);
        };
      },
    }),
    [],
  );
  const world = useMemo<World>(() => ({ ...controls, mode, layout }), [controls, mode, layout]);

  return (
    <WorldContext.Provider value={world}>
      <div ref={root} className="world" data-live={mode === 'live' ? '' : undefined} aria-hidden>
        <canvas ref={canvas} />
      </div>
      {children}
    </WorldContext.Provider>
  );
}

/** Holds the shared scene on one shot while this page is open; arriving from another page glides the camera there. */
export function WorldShot({ at }: { at: number }) {
  const world = useWorld();
  const { setProgress, setActive, setQuiet, setOffset } = world;
  useEffect(() => {
    setQuiet(true);
    setOffset(0);
    setActive(true);
    setProgress(at, true);
  }, [at, setProgress, setActive, setQuiet, setOffset]);
  return null;
}
