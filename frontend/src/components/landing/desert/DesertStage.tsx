'use client';

import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { SCENES, type SceneKey } from './scenes';

type Tick = { id: string; name: string };

/**
 * The place behind every page of the public site: one day in the desert, from dawn to night.
 * Each section marked data-scene names its picture. Scrolling from one to the next turns the
 * page: the next picture rises over the current one along a dune's crest, sand blows off the
 * crest, and the sun moves along the day line at the bottom until it thins into the moon.
 * The pointer turns the wind and carries a lantern. A page with one scene simply stands still.
 */
export function DesertStage({ leftToRight, label }: { leftToRight: boolean; label: string }) {
  const pathname = usePathname();
  const stage = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const navRef = useRef<HTMLElement>(null);
  const [ticks, setTicks] = useState<Tick[]>([]);

  // The sections of this page, read after it renders (the layout stays mounted between pages).
  useEffect(() => {
    const found = [...document.querySelectorAll<HTMLElement>('[data-scene]')];
    setTicks(found.length > 1 ? found.map((el, n) => ({ id: el.id || `scene-${n}`, name: el.dataset.name ?? '' })) : []);
  }, [pathname]);

  useEffect(() => {
    const root = stage.current?.parentElement;
    const canvas = canvasRef.current;
    const c = canvas?.getContext('2d');
    if (!root || !canvas || !c || !stage.current) return;

    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const pages = [...document.querySelectorAll<HTMLElement>('[data-scene]')];
    const layers = [...stage.current.querySelectorAll<HTMLElement>('.desert-scene')];
    const pictures = layers.map(layer => layer.firstElementChild as HTMLElement);
    const keys = SCENES.map(scene => scene.key);
    const scenes = pages.map(page => SCENES[Math.max(0, keys.indexOf(page.dataset.scene as SceneKey))]);
    const deep = pages.map(page => Number(page.dataset.deep ?? 0));
    const words = pages.map(page => page.querySelector<HTMLElement>('.desert-in'));
    const tickLinks = navRef.current ? [...navRef.current.querySelectorAll<HTMLElement>('a')] : [];
    const LAST = pages.length - 1;
    const flip = leftToRight ? -1 : 1;
    if (pages.length === 0) return;

    // Proximity snapping only where there are pages to turn; tall pages still scroll freely.
    document.documentElement.classList.toggle('desert-snap', pages.length > 1);

    let width = 1;
    let height = 1;
    let ratio = 1;
    let tops: number[] = [];
    let tickX: number[] = [];
    let lineY = 0;
    const resize = () => {
      ratio = Math.min(2, devicePixelRatio || 1);
      width = innerWidth;
      height = innerHeight;
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      tops = pages.map(page => page.getBoundingClientRect().top + scrollY);
      tickX = tickLinks.map(tick => {
        const box = tick.getBoundingClientRect();
        return box.left + box.width / 2;
      });
      lineY = navRef.current?.firstElementChild?.getBoundingClientRect().top ?? 0;
    };

    let seed = 23;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const GRAINS = Array.from({ length: 150 }, () => ({ x: random(), y: random(), light: 0.15 + random() * 0.5, depth: 0.25 + random() * 0.75, beat: random() * 6.28 }));
    const SPRAY = Array.from({ length: 70 }, () => ({ x: random(), start: random(), reach: 0.4 + random() * 0.9, size: 0.6 + random() * 1.4 }));
    const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
    const clamp = (t: number) => Math.min(1, Math.max(0, t));
    const frac = (t: number) => ((t % 1) + 1) % 1;
    const mix = (a: readonly number[], b: readonly number[], k: number) => a.map((value, n) => value + (b[n] - value) * k);

    // Where we are between pages: page index plus 0..1. The turn happens over the last screenful of each page.
    const place = () => {
      const y = scrollY;
      let i = 0;
      while (i < LAST && y >= tops[i + 1]) i++;
      if (i === LAST) return i;
      return i + clamp((y - (tops[i + 1] - height)) / height);
    };

    // The crest of the dune that carries the next scene upward. p = 0: below the screen; p = 1: above it.
    const crest = (x: number, n: number, p: number) => {
      const tall = height * 0.17;
      const base = height + tall - p * (height + 2 * tall);
      return base - tall * (0.55 * Math.sin(x * 3.1 + n * 1.9) + 0.27 * Math.sin(x * 7.3 + n * 0.7) + 0.18 * Math.sin(x * 13 + n * 2.3));
    };

    const look = { x: 0, y: 0, tx: 0, ty: 0 };
    const light = { x: -999, y: -999, tx: -999, ty: -999, on: 0, want: 0 };
    let nowAt = place();
    let seen = 0;
    let marked = -1;
    let drift = 0;
    let shownA = -1;
    let shownB = -1;

    const draw = (now: number) => {
      const at = place();
      // The scene follows the scroll with a little weight. Timed, so a slow frame rate cannot leave it behind.
      const gap = Math.min(1000, now - seen);
      seen = now;
      nowAt += (at - nowAt) * (calm ? 1 : 1 - Math.exp(-gap / 130));
      const i = Math.max(0, Math.min(LAST - 1, Math.floor(nowAt)));
      const k = LAST === 0 ? 0 : calm ? Math.round(clamp(nowAt - i)) : ease(clamp(nowAt - i));
      const next = Math.min(LAST, i + 1);

      const lead = Math.round(at);
      if (lead !== marked) {
        marked = lead;
        tickLinks.forEach((tick, n) => tick.setAttribute('aria-current', String(n === lead)));
      }

      look.x += (look.tx - look.x) * 0.045;
      look.y += (look.ty - look.y) * 0.045;
      light.x += (light.tx - light.x) * 0.12;
      light.y += (light.ty - light.y) * 0.12;
      light.on += (light.want - light.on) * 0.06;
      root.style.setProperty('--desert-mx', look.x.toFixed(3));
      root.style.setProperty('--desert-my', look.y.toFixed(3));
      root.style.setProperty('--desert-tint', mix(scenes[i].tint, scenes[next].tint, k).map(Math.round).join(' '));
      root.style.setProperty('--desert-deep', (deep[i] + (deep[next] - deep[i]) * k).toFixed(3));

      // Pictures: the current one stays put; the next one is cut along the rising crest.
      const a = keys.indexOf(scenes[i].key);
      const b = k > 0 ? keys.indexOf(scenes[next].key) : -1;
      if (a !== shownA || b !== shownB) {
        layers.forEach((layer, n) => {
          layer.style.visibility = n === a || n === b ? 'visible' : 'hidden';
          layer.style.zIndex = n === b ? '1' : '0';
          if (n !== b) layer.style.clipPath = 'none';
        });
        shownA = a;
        shownB = b;
      }
      if (b >= 0 && b !== a) {
        if (k < 1) {
          let edge = '';
          for (let s = 0; s <= 32; s++) edge += `${((s / 32) * width).toFixed(1)}px ${crest(s / 32, next, k).toFixed(1)}px,`;
          layers[b].style.clipPath = `polygon(${edge}${width}px ${height}px,0 ${height}px)`;
        } else layers[b].style.clipPath = 'none';
      }
      if (!calm) {
        [
          [a, i],
          [b, next],
        ].forEach(([layer, page]) => {
          if (layer < 0) return;
          const along = clamp((nowAt - page + 1) / 2); // 0 as it arrives, 1 as it leaves
          pictures[layer].style.transform = `translate3d(${(look.x * -14).toFixed(1)}px, ${(look.y * -9 + (along - 0.5) * -26).toFixed(1)}px, 0) scale(${(flip * (1.07 - along * 0.05)).toFixed(4)}, ${(1.07 - along * 0.05).toFixed(4)})`;
        });
        words.forEach((inner, n) => {
          if (!inner) return;
          const off = n - nowAt;
          inner.style.setProperty('--desert-see', clamp(1 - Math.abs(off) * 2.1).toFixed(3));
          inner.style.setProperty('--desert-slide', (off * 90 * flip).toFixed(1));
        });
      }

      c.setTransform(ratio, 0, 0, ratio, 0, 0);
      c.clearRect(0, 0, width, height);

      // Wind: sand drifts across every scene. The pointer turns the wind and parts the grains around it.
      const wind = look.x * 1.7 - 0.8 * flip;
      drift += gap * wind * 0.00005;
      c.strokeStyle = '#ffe9c4';
      c.lineCap = 'round';
      if (!calm)
        for (let n = 0, some = width < 960 ? 55 : GRAINS.length; n < some; n++) {
          const g = GRAINS[n];
          let x = frac(g.x + drift * g.depth) * width;
          let y = frac(g.y - nowAt * g.depth * 0.14 + Math.sin(now / 2300 + g.beat) * 0.006) * height;
          const far = Math.hypot(x - light.x, y - light.y);
          if (far < 150 && far > 1) {
            const push = (150 - far) * 0.4 * light.on;
            x += ((x - light.x) / far) * push;
            y += ((y - light.y) / far) * push;
          }
          c.globalAlpha = g.light * 0.6;
          c.lineWidth = 0.5 + g.depth * 0.8;
          c.beginPath();
          c.moveTo(x, y);
          c.lineTo(x + wind * (4 + g.depth * 12), y + g.depth);
          c.stroke();
        }

      // The lantern the pointer carries.
      if (light.on > 0.01) {
        c.globalCompositeOperation = 'lighter';
        const beam = c.createRadialGradient(light.x, light.y, 0, light.x, light.y, 280);
        beam.addColorStop(0, `rgba(255, 196, 110, ${0.2 * light.on})`);
        beam.addColorStop(0.45, `rgba(232, 140, 60, ${0.08 * light.on})`);
        beam.addColorStop(1, 'rgba(200, 100, 40, 0)');
        c.fillStyle = beam;
        c.globalAlpha = 1;
        c.fillRect(light.x - 280, light.y - 280, 560, 560);
        c.globalCompositeOperation = 'source-over';
      }

      // The crest while a page turns: a lit edge, and sand blowing off it.
      const turning = Math.sin(Math.PI * k);
      if (!calm && turning > 0.01) {
        c.globalAlpha = turning * 0.9;
        c.lineWidth = 1.6;
        c.strokeStyle = '#ffe2ad';
        c.beginPath();
        for (let s = 0; s <= 64; s++) {
          const x = (s / 64) * width;
          const y = crest(s / 64, next, k);
          if (s) c.lineTo(x, y);
          else c.moveTo(x, y);
        }
        c.stroke();
        c.fillStyle = '#ffe9c4';
        for (const mote of SPRAY) {
          const age = frac(now / 1100 + mote.start);
          c.globalAlpha = turning * (1 - age) * 0.85;
          c.beginPath();
          c.arc(mote.x * width + wind * age * 90 * mote.reach, crest(mote.x, next, k) - age * 46 * mote.reach, mote.size, 0, 6.2832);
          c.fill();
        }
      }

      // The day line: the sun travels from the first tick to the last and thins into a crescent at night.
      if (tickX.length > 1) {
        const sunX = tickX[i] + (tickX[next] - tickX[i]) * k;
        const hour = scenes[i].hour + (scenes[next].hour - scenes[i].hour) * k; // 0 dawn .. 7 night
        const sunY = lineY - 16 - Math.sin((Math.PI * hour) / 7) * 20;
        const tone = mix(scenes[i].sun, scenes[next].sun, k).map(Math.round).join(', ');
        c.globalAlpha = 0.35;
        c.strokeStyle = '#fbf4e6';
        c.lineWidth = 1;
        c.beginPath();
        c.moveTo(tickX[0], lineY);
        c.lineTo(tickX[LAST], lineY);
        c.stroke();
        c.globalAlpha = 0.95;
        c.strokeStyle = '#f2b352';
        c.lineWidth = 1.5;
        c.beginPath();
        c.moveTo(tickX[0], lineY);
        c.lineTo(sunX, lineY);
        c.stroke();
        c.globalAlpha = 1;
        const halo = c.createRadialGradient(sunX, sunY, 0, sunX, sunY, 30);
        halo.addColorStop(0, `rgba(${tone}, 0.55)`);
        halo.addColorStop(1, `rgba(${tone}, 0)`);
        c.fillStyle = halo;
        c.fillRect(sunX - 30, sunY - 30, 60, 60);
        c.fillStyle = `rgb(${tone})`;
        c.beginPath();
        c.arc(sunX, sunY, 7.5, 0, 6.2832);
        c.fill();
        const moon = clamp((hour - 5.5) / 0.9);
        if (moon > 0) {
          c.globalCompositeOperation = 'destination-out';
          c.beginPath();
          c.arc(sunX + 4.8, sunY - 1.8, 6.2 * moon, 0, 6.2832);
          c.fill();
          c.globalCompositeOperation = 'source-over';
        }
        const time = pages[lead]?.dataset.time;
        if (time) {
          c.fillStyle = '#fbf4e6';
          c.direction = leftToRight ? 'ltr' : 'rtl';
          c.textAlign = 'center';
          c.font = `400 12.5px ${getComputedStyle(document.body).fontFamily}`;
          c.globalAlpha = 0.9 * (1 - turning);
          c.fillText(time, Math.min(width - 44, Math.max(44, sunX)), sunY - 16);
        }
      }
      c.globalAlpha = 1;
    };

    resize();
    nowAt = place();
    const settle = () => {
      resize();
      if (calm) draw(performance.now());
    };
    addEventListener('resize', settle);
    document.fonts?.ready.then(settle);
    // Pictures and late content change the page's height after the first measure.
    const watcher = new ResizeObserver(settle);
    watcher.observe(document.body);

    let frame = 0;
    const still = () => draw(performance.now());
    const loop = (now: number) => {
      draw(now);
      frame = requestAnimationFrame(loop);
    };
    const visible = () => {
      cancelAnimationFrame(frame);
      if (!document.hidden) frame = requestAnimationFrame(loop);
    };
    // Pointer: mouse and pen only. A finger scrolls; it should not turn the wind.
    const move = (event: PointerEvent) => {
      if (event.pointerType === 'touch') return;
      look.tx = (event.clientX / innerWidth) * 2 - 1;
      look.ty = (event.clientY / innerHeight) * 2 - 1;
      if (light.want === 0) {
        light.x = event.clientX;
        light.y = event.clientY;
      }
      light.tx = event.clientX;
      light.ty = event.clientY;
      light.want = 1;
    };
    const leave = () => {
      look.tx = 0;
      look.ty = 0;
      light.want = 0;
    };

    if (calm) {
      still();
      addEventListener('scroll', still, { passive: true });
    } else {
      frame = requestAnimationFrame(loop);
      document.addEventListener('visibilitychange', visible);
      addEventListener('pointermove', move, { passive: true });
      document.documentElement.addEventListener('pointerleave', leave);
    }

    return () => {
      cancelAnimationFrame(frame);
      watcher.disconnect();
      removeEventListener('resize', settle);
      removeEventListener('scroll', still);
      removeEventListener('pointermove', move);
      document.removeEventListener('visibilitychange', visible);
      document.documentElement.removeEventListener('pointerleave', leave);
      document.documentElement.classList.remove('desert-snap');
      words.forEach(inner => {
        inner?.style.removeProperty('--desert-see');
        inner?.style.removeProperty('--desert-slide');
      });
    };
  }, [pathname, leftToRight, ticks.length]);

  return (
    <>
      <div ref={stage} className="desert-stage" aria-hidden>
        {SCENES.map(scene => (
          <div key={scene.key} className="desert-scene">
            {/* Decorative full-bleed backdrop, cut and moved per frame; next/image cannot do that. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={`/assets/desert/${scene.key}.jpg`} alt="" decoding="async" style={leftToRight ? { transform: 'scaleX(-1)' } : undefined} />
          </div>
        ))}
      </div>
      <div className="desert-shade" aria-hidden />
      <canvas ref={canvasRef} className="desert-air" aria-hidden />
      {ticks.length > 1 && (
        <nav ref={navRef} className="desert-day" aria-label={label}>
          <div>
            {ticks.map(tick => (
              <a key={tick.id} href={`#${tick.id}`}>
                {tick.name}
              </a>
            ))}
          </div>
        </nav>
      )}
    </>
  );
}
