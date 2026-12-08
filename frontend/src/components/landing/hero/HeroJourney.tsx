'use client';

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import { buildLayout } from './layout';
import type { Anchor, SceneHandle } from './scene';
import { StillStar } from './StillStar';

/**
 * The home page's opening: one 3D place the camera crosses as the page scrolls.
 * All words, links and buttons are HTML over the canvas. The section is tall and its
 * stage is sticky, so the page's own scroll position is the only clock. With reduced
 * motion, or without WebGL, the same content is laid out as an ordinary page over a
 * still drawing of the star (see `.journey` in globals.css).
 */

type Company = { name: string; count: number };

export type HeroCopy = {
  label: string;
  title: string;
  lead: string;
  action: string;
  skipScene: string;
  hint: string;
  beat2Title: string;
  beat2Body: string;
  beat3Title: string;
  beat3Body: string;
  /** One per company, in the same order: "50 agents". */
  agentLabels: string[];
};

type Props = {
  companies: Company[];
  copy: HeroCopy;
  /** English: the place is mirrored so the words still start on the reading side. */
  leftToRight?: boolean;
  actionHref: string;
  afterHref: string;
};

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));
const range = (value: number, from: number, to: number) => clamp01((value - from) / (to - from));

/** How visible each block of words is at a scroll progress. */
const BEATS = [
  (p: number) => 1 - range(p, 0.13, 0.23),
  (p: number) => range(p, 0.38, 0.47) * (1 - range(p, 0.62, 0.7)),
  (p: number) => range(p, 0.9, 0.97),
];
/** Where to scroll so that a block is on screen, when it takes keyboard focus. */
const BEAT_AT = [0, 0.54, 1];

export function HeroJourney({ companies, copy, leftToRight = false, actionHref, afterHref }: Props) {
  const layout = useMemo(() => buildLayout(companies.map(company => company.count), leftToRight), [companies, leftToRight]);
  const section = useRef<HTMLElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const beats = useRef<(HTMLDivElement | null)[]>([]);
  const labels = useRef<(HTMLLIElement | null)[]>([]);
  const hint = useRef<HTMLParagraphElement>(null);
  const [mode, setMode] = useState<'loading' | 'live' | 'static'>('loading');

  useEffect(() => {
    const root = section.current;
    const surface = canvas.current;
    if (!root || !surface) return;

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (reduced.matches) {
      setMode('static');
      const onChange = () => window.location.reload();
      reduced.addEventListener('change', onChange);
      return () => reduced.removeEventListener('change', onChange);
    }

    let handle: SceneHandle | null = null;
    let cancelled = false;

    const progress = () => {
      const travel = root.offsetHeight - window.innerHeight;
      return travel > 0 ? clamp01(-root.getBoundingClientRect().top / travel) : 0;
    };

    const paint = (p: number, anchors?: Anchor[]) => {
      BEATS.forEach((visibility, i) => {
        const beat = beats.current[i];
        if (!beat) return;
        const opacity = visibility(p);
        beat.style.opacity = opacity.toFixed(3);
        beat.style.setProperty('--shift', `${((1 - opacity) * 14).toFixed(1)}px`);
        beat.style.pointerEvents = opacity > 0.6 ? 'auto' : 'none';
      });
      if (hint.current) hint.current.style.opacity = (1 - range(p, 0.01, 0.06)).toFixed(3);
      const named = range(p, 0.84, 0.93);
      labels.current.forEach((label, i) => {
        const anchor = anchors?.[i];
        if (!label) return;
        label.style.opacity = anchor?.visible ? named.toFixed(3) : '0';
        if (anchor) label.style.transform = `translate(${anchor.x.toFixed(1)}px, ${anchor.y.toFixed(1)}px) translate(-50%, -100%)`;
      });
    };

    const onScroll = () => {
      const p = progress();
      if (handle) handle.setProgress(p);
      else paint(p);
    };
    const onResize = () => {
      handle?.resize();
      onScroll();
    };
    const onPointer = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse') return;
      handle?.setPointer((event.clientX / window.innerWidth) * 2 - 1, (event.clientY / window.innerHeight) * 2 - 1);
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onResize);
    window.addEventListener('pointermove', onPointer, { passive: true });
    onScroll();

    // The scene only draws while some of it is on screen.
    const watcher = new IntersectionObserver(([entry]) => handle?.setActive(entry.isIntersecting));
    watcher.observe(root);

    import('./scene')
      .then(({ createScene }) => {
        if (cancelled) return;
        handle = createScene(surface, { layout, mirror: leftToRight, onFrame: paint, onFirstFrame: () => setMode('live') });
        handle.setProgress(progress());
      })
      .catch(() => {
        // No WebGL, or the scene could not start: the still drawing and the same content remain.
        if (!cancelled) setMode('static');
      });

    return () => {
      cancelled = true;
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('pointermove', onPointer);
      watcher.disconnect();
      handle?.dispose();
    };
  }, [layout, leftToRight]);

  /** A block that takes keyboard focus while it is off screen is scrolled into its shot. */
  const reveal = (index: number) => () => {
    const root = section.current;
    const beat = beats.current[index];
    if (!root || !beat || mode === 'static' || Number(beat.style.opacity || (index === 0 ? 1 : 0)) > 0.6) return;
    const top = root.getBoundingClientRect().top + window.scrollY;
    window.scrollTo({ top: top + (root.offsetHeight - window.innerHeight) * BEAT_AT[index] });
  };

  return (
    <section
      ref={section}
      className="journey"
      data-live={mode === 'live' ? '' : undefined}
      data-static={mode === 'static' ? '' : undefined}
      aria-label={copy.label}
    >
      <div className="journey-stage">
        <div className="journey-shot">
          <StillStar layout={layout} className="journey-still" />
          <canvas ref={canvas} className="journey-canvas" aria-hidden />
        </div>

        <ul className="journey-labels" aria-hidden>
          {companies.map((company, i) => (
            <li key={company.name} ref={node => { labels.current[i] = node; }}>
              <span className="block text-[13px] font-semibold leading-5 text-ink">{company.name}</span>
              <span className="block text-xs tabular-nums text-accent">{copy.agentLabels[i]}</span>
            </li>
          ))}
        </ul>

        <div className="journey-beat" data-beat="1" ref={node => { beats.current[0] = node; }} onFocusCapture={reveal(0)}>
          <h1 className={leftToRight ? 'mx-auto max-w-[18ch] text-balance text-[clamp(2.1rem,5.6vw,4.9rem)] font-bold leading-[1.08] tracking-tight' : 'text-balance text-[clamp(2.5rem,7.4vw,6.4rem)] font-bold leading-[1.18]'}>{copy.title}</h1>
          <p className="mx-auto mt-4 max-w-[34rem] text-pretty text-base leading-8 text-ink/80 sm:text-lg sm:leading-9">
            <span dir="ltr">Najem AI 2.0</span>{leftToRight ? ' is ' : ' '}{leftToRight ? copy.lead.charAt(0).toLowerCase() + copy.lead.slice(1) : copy.lead}
          </p>
          <p className="mt-6 flex items-center justify-center gap-4 text-sm">
            <Link href={actionHref} className="rounded-[14px] bg-accent px-6 py-3 font-semibold text-night shadow-glow transition-colors hover:bg-accent-hover">
              {copy.action}
            </Link>
            <a href={afterHref} className="rounded-[12px] px-2 py-3 text-ink/75 underline decoration-ink/30 underline-offset-8 transition-colors hover:text-ink">
              {copy.skipScene}
            </a>
          </p>
          <p ref={hint} className="journey-hint" aria-hidden>
            <span className="journey-hint-line" />
            {copy.hint}
          </p>
        </div>

        <div className="journey-beat" data-beat="2" ref={node => { beats.current[1] = node; }} onFocusCapture={reveal(1)}>
          <h2 className="text-balance text-[clamp(1.7rem,3.4vw,2.9rem)] font-bold leading-[1.35]">{copy.beat2Title}</h2>
          <p className="mt-4 text-pretty text-base leading-8 text-ink/80">
            {copy.beat2Body}
          </p>
        </div>

        <div className="journey-beat" data-beat="3" ref={node => { beats.current[2] = node; }} onFocusCapture={reveal(2)}>
          <h2 className="text-balance text-[clamp(1.9rem,4.4vw,3.6rem)] font-bold leading-[1.3]">{copy.beat3Title}</h2>
          <p className="mx-auto mt-3 max-w-[36rem] text-pretty text-base leading-8 text-ink/80">
            {copy.beat3Body}
          </p>
          <p className="mt-6">
            <Link href={actionHref} className="inline-block rounded-[14px] bg-accent px-8 py-3.5 text-base font-semibold text-night shadow-glow transition-colors hover:bg-accent-hover">
              {copy.action}
            </Link>
          </p>
        </div>
      </div>
    </section>
  );
}
