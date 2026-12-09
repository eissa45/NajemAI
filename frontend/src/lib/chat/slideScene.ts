import { plain } from '@/lib/chat/blocks';
import type { Slide } from '@/lib/chat/slides';

/*
 * Slide designs as scenes: each slide becomes a list of shapes and text boxes in inches on a
 * 13.333 × 7.5 canvas, drawn the same way on screen, in the PowerPoint file and in the PDF.
 * x is measured from the left edge; text reads right to left inside its box.
 *
 * The layout of a slide follows its content: the first slide is a cover, a slide whose points
 * carry figures shows them as a row of numbers, two to four short points become columns, the
 * last slide closes the deck, and anything else is a list.
 */

export const W = 13.333;
export const H = 7.5;

type Pt = [number, number];

export type El =
  | { t: 'rect'; x: number; y: number; w: number; h: number; fill?: string; line?: string; lw?: number; alpha?: number }
  /** A photograph from /public, cropped to fill its box. */
  | { t: 'image'; x: number; y: number; w: number; h: number; src: string }
  /** A colour that fades from one opacity to another across its box, to lay text over a photograph. */
  | { t: 'fade'; x: number; y: number; w: number; h: number; color: string; from: number; to: number; dir: 'x' | 'y' }
  | { t: 'ellipse'; x: number; y: number; w: number; h: number; fill?: string; line?: string; lw?: number }
  | { t: 'line'; x1: number; y1: number; x2: number; y2: number; color: string; lw: number }
  | { t: 'poly'; pts: Pt[]; fill?: string; line?: string; lw?: number; open?: boolean }
  | {
      t: 'text'; x: number; y: number; w: number; h: number; text: string; size: number; color: string;
      bold?: boolean; serif?: boolean; align?: 'right' | 'left' | 'center'; valign?: 'top' | 'middle' | 'bottom';
      lh?: number; fill?: string; pad?: number;
    }
  | {
      t: 'list'; x: number; y: number; w: number; h: number; items: string[]; size: number; color: string;
      marker: 'dot' | 'square' | 'dash'; markerColor: string; lh?: number; gap?: number;
    };

type Region = { x: number; y: number; w: number; h: number };

export interface SlideDesign {
  id: string;
  name: string;
  /** One line on where it suits. */
  use: string;
  /** The name and line shown on /en. */
  name_en: string;
  use_en: string;
  bg: string;
  ink: string;
  text: string;
  muted: string;
  accent: string;
  rule: string;
  surface: string;
  serif: boolean;
  stat: 'rule' | 'slash' | 'topline';
  statValue: string;
  column: 'topline' | 'card' | 'rule';
  marker: 'dot' | 'square' | 'dash';
  cover: (c: Ctx) => El[];
  /** Decoration and running heads of the inner slides, and where their content goes. */
  page: (c: Ctx) => { els: El[]; body: Region };
}

export interface Stat { value: string; label: string }

export interface Ctx {
  d: SlideDesign;
  slide: Slide;
  index: number;
  total: number;
  /** The deck's own title, used as the running head. */
  deck: string;
  year: string;
  kind: 'cover' | 'stats' | 'columns' | 'list' | 'closing';
  stats: Stat[];
  /** Points that are not figures. */
  rest: string[];
  points: string[];
  page: string;
}

/* ---------- reading the content ---------- */

const UNIT = '(?:ألف|مليون|مليار|درهم|دولار|ساعات|ساعة|ساعتين|أيام|يوماً|يوم|سنوات|سنة|أشهر|شهراً|شهر|دقائق|دقيقة|نقطة)';
const FIGURE = new RegExp(`(\\d[\\d,.]*)(\\s*(?:%|٪|×|x))?(\\s+${UNIT})?`);

/** A point that leads with a figure, as value and label: «نمو الإيرادات 28%» → 28% / نمو الإيرادات. */
export function readStat(point: string): Stat | null {
  const text = plain(point).trim();
  const m = text.match(FIGURE);
  if (!m || m.index === undefined) return null;
  const [whole, number, sign = '', unit = ''] = m;
  if (/^(19|20)\d\d$/.test(number) && !sign && !unit) return null;
  let value = `${number}${sign.trim()}${unit ? ` ${unit.trim()}` : ''}`;
  let before = text.slice(0, m.index).trim();
  const after = text.slice(m.index + whole.length).trim().replace(/^[،,:—–-]\s*/, '');
  const more = before.match(/\s*(أكثر من|اكثر من|فوق|أكثر|over|more than)$/i);
  if (more) {
    value = `+${value}`;
    before = before.slice(0, more.index).trim();
  }
  const words = before ? before.split(/\s+/).length : 0;
  let label = after && (words <= 2 || /من$/.test(before)) ? after : [before, after].filter(Boolean).join(' ');
  label = label.replace(/[:：،,—–-]+$/, '').trim();
  if (value.length > 14 || label.length > 70) return null;
  return { value, label };
}

const pad2 = (n: number) => String(n).padStart(2, '0');

export function context(d: SlideDesign, slides: Slide[], index: number): Ctx {
  const slide = slides[index];
  const points = slide.points.map(p => plain(p).trim()).filter(Boolean);
  const read = points.map(readStat);
  const stats = read.filter((s): s is Stat => s !== null);
  const rest = points.filter((_, i) => read[i] === null);
  const all = slides.map(s => [s.title, ...s.points].join(' ')).join(' ');
  const year = all.match(/\b(20\d\d)\b/)?.[1] ?? String(new Date().getFullYear());
  const total = slides.length;

  let kind: Ctx['kind'];
  if (index === 0) kind = 'cover';
  else if (stats.length >= 2 && stats.length >= points.length / 2) kind = 'stats';
  else if (index === total - 1 && total >= 3 && points.length <= 4) kind = 'closing';
  else if (points.length >= 2 && points.length <= 4 && points.every(p => p.length <= 95)) kind = 'columns';
  else kind = 'list';

  return {
    d, slide, index, total, kind, points, year,
    stats: stats.slice(0, 4),
    rest: kind === 'stats' || kind === 'cover' ? rest : points,
    deck: plain(slides[0]?.title ?? '').slice(0, 70),
    // Left-to-right marks keep «02 / 06» in order inside right-to-left text.
    page: `${pad2(index + 1)}\u200E / \u200E${pad2(total)}`,
  };
}

/* ---------- type sizes that fit ---------- */

/** The largest size, in points, at which the text fits its box, from an average Arabic letter width. */
export function fit(text: string, w: number, h: number, max: number, min: number, lh = 1.3, bold = true): number {
  const em = bold ? 0.56 : 0.5;
  for (let size = max; size > min; size -= 1) {
    const perLine = Math.max(1, Math.floor((w * 72) / (size * em)));
    const lines = text.split('\n').reduce((n, part) => n + Math.max(1, Math.ceil(part.length / perLine)), 0);
    if ((lines * size * lh) / 72 <= h) return size;
  }
  return min;
}

/* ---------- shared pieces ---------- */

const txt = (o: Omit<Extract<El, { t: 'text' }>, 't'>): El => ({ t: 'text', ...o });

function statsRow(c: Ctx, r: Region, opts: { value?: string; label?: string; max?: number } = {}): El[] {
  const { d } = c;
  const n = c.stats.length;
  if (!n) return [];
  const gap = 0.35;
  const cw = (r.w - gap * (n - 1)) / n;
  const valueH = r.h * 0.58;
  const longest = c.stats.reduce((a, s) => (s.value.length > a.length ? s.value : a), '');
  const size = fit(longest, cw - 0.1, valueH, opts.max ?? 46, 20, 1.1);
  const els: El[] = [];
  c.stats.forEach((s, i) => {
    const x = r.x + r.w - (i + 1) * cw - i * gap;
    if (d.stat === 'topline') els.push({ t: 'rect', x: x + cw - 0.5, y: r.y, w: 0.5, h: 0.05, fill: d.accent });
    const top = d.stat === 'topline' ? r.y + 0.15 : r.y;
    els.push(txt({ x, y: top, w: cw, h: valueH, text: s.value, size, color: opts.value ?? d.statValue, bold: true, serif: d.serif, valign: 'bottom', lh: 1.1 }));
    els.push(txt({ x, y: top + valueH + 0.06, w: cw, h: r.h - valueH - 0.06, text: s.label, size: fit(s.label, cw, r.h - valueH - 0.06, 14, 9, 1.3, false), color: opts.label ?? d.muted, lh: 1.3 }));
    if (i < n - 1) {
      const sx = x - gap / 2;
      if (d.stat === 'rule') els.push({ t: 'line', x1: sx, y1: r.y + 0.1, x2: sx, y2: r.y + r.h - 0.05, color: d.rule, lw: 1 });
      if (d.stat === 'slash') els.push({ t: 'line', x1: sx + 0.14, y1: r.y + 0.1, x2: sx - 0.14, y2: r.y + r.h - 0.05, color: d.accent, lw: 1.5 });
    }
  });
  return els;
}

/** Kicker, title and subtitle stacked in a column; returns the shapes and where the stack ends. */
function coverStack(c: Ctx, r: { x: number; w: number; kickerY: number; titleY: number; titleH: number; max?: number }, colors: { kicker?: string; title?: string; sub?: string } = {}) {
  const { d } = c;
  const [subtitle, ...meta] = c.rest;
  const kicker = meta.length ? meta.join('  |  ') : `عرض تقديمي ${c.year}`;
  const title = plain(c.slide.title);
  const size = fit(title, r.w, r.titleH, r.max ?? 46, 26, 1.2);
  const els: El[] = [
    txt({ x: r.x, y: r.kickerY, w: r.w, h: 0.35, text: kicker, size: 12, color: colors.kicker ?? d.accent, bold: true }),
    txt({ x: r.x, y: r.titleY, w: r.w, h: r.titleH, text: title, size, color: colors.title ?? d.ink, bold: true, serif: d.serif, valign: 'bottom', lh: 1.2 }),
  ];
  let end = r.titleY + r.titleH;
  if (subtitle) {
    const sh = 0.75;
    els.push(txt({ x: r.x, y: end + 0.2, w: r.w, h: sh, text: subtitle, size: fit(subtitle, r.w, sh, 18, 12, 1.35, false), color: colors.sub ?? d.text, lh: 1.35 }));
    end += 0.2 + sh;
  }
  return { els, end };
}

/** The title of an inner slide at the top of its body region; returns what is left below it. */
function heading(c: Ctx, r: Region, opts: { rule?: boolean; color?: string } = {}): { els: El[]; rest: Region } {
  const { d } = c;
  const title = plain(c.slide.title);
  const h = 0.95;
  const els: El[] = [txt({ x: r.x, y: r.y, w: r.w, h, text: title, size: fit(title, r.w, h, 32, 20, 1.2), color: opts.color ?? d.ink, bold: true, serif: d.serif, valign: 'middle', lh: 1.2 })];
  let y = r.y + h + 0.2;
  if (opts.rule !== false) {
    els.push({ t: 'line', x1: r.x, y1: y, x2: r.x + r.w, y2: y, color: d.rule, lw: 0.75 });
    els.push({ t: 'rect', x: r.x + r.w - 0.9, y: y - 0.025, w: 0.9, h: 0.05, fill: d.accent });
  }
  y += 0.35;
  return { els, rest: { x: r.x, y, w: r.w, h: r.y + r.h - y } };
}

function splitPoint(p: string): { head: string; body: string } {
  const m = p.match(/^(.{2,40}?)\s*[:：—–]\s+(.+)$/);
  return m ? { head: m[1], body: m[2] } : { head: '', body: p };
}

function body(c: Ctx, r: Region): El[] {
  const { d } = c;
  if (c.kind === 'stats') {
    const els = statsRow(c, { x: r.x, y: r.y + 0.2, w: r.w, h: Math.min(2.2, r.h * 0.55) });
    if (c.rest.length) {
      const y = r.y + Math.min(2.2, r.h * 0.55) + 0.6;
      els.push({ t: 'list', x: r.x, y, w: r.w, h: r.y + r.h - y, items: c.rest, size: fit(c.rest.join('\n'), r.w - 0.4, r.y + r.h - y, 18, 12, 1.5, false), color: d.text, marker: d.marker, markerColor: d.accent, lh: 1.5, gap: 6 });
    }
    return els;
  }
  if (c.kind === 'columns') {
    const n = c.points.length;
    const gap = 0.4;
    const cw = (r.w - gap * (n - 1)) / n;
    const parts = c.points.map(splitPoint);
    const els: El[] = [];
    const longest = parts.reduce((a, p) => (p.body.length > a.length ? p.body : a), '');
    const bodySize = fit(longest, cw - 0.5, r.h - 1.3, 20, 12, 1.45, false);
    const shown = parts.some(p => p.head) ? Math.min(bodySize, 18) : bodySize;
    const perLine = Math.max(1, Math.floor(((cw - 0.6) * 72) / (shown * 0.5)));
    const tallest = Math.max(...parts.map(p => Math.ceil(p.body.length / perLine)));
    const cardH = Math.min(r.h, (tallest * shown * 1.45) / 72 + (parts.some(p => p.head) ? 0.9 : 0) + 0.85);
    parts.forEach((p, i) => {
      const x = r.x + r.w - (i + 1) * cw - i * gap;
      const inset = d.column === 'card' ? 0.3 : 0;
      if (d.column === 'card') els.push({ t: 'rect', x, y: r.y, w: cw, h: cardH, fill: d.surface });
      if (d.column === 'topline') els.push({ t: 'rect', x, y: r.y, w: cw, h: 0.06, fill: d.accent });
      if (d.column === 'rule' && i < n - 1) els.push({ t: 'line', x1: x - gap / 2, y1: r.y, x2: x - gap / 2, y2: r.y + cardH, color: d.rule, lw: 0.75 });
      let y = r.y + (d.column === 'topline' ? 0.3 : inset);
      if (p.head) {
        els.push(txt({ x: x + inset, y, w: cw - inset * 2, h: 0.8, text: p.head, size: fit(p.head, cw - inset * 2, 0.8, 20, 13, 1.25), color: d.ink, bold: true, valign: 'top', lh: 1.25 }));
        y += 0.9;
      }
      els.push(txt({ x: x + inset, y, w: cw - inset * 2, h: r.y + cardH - y - inset / 2, text: p.body, size: shown, color: d.text, valign: 'top', lh: 1.45 }));
    });
    return els;
  }
  const items = c.points;
  if (items.length > 5) {
    const half = Math.ceil(items.length / 2);
    const cw = (r.w - 0.5) / 2;
    const size = fit(items.join('\n'), cw - 0.4, r.h * 1.0, 20, 12, 1.5, false);
    return [
      { t: 'list', x: r.x + cw + 0.5, y: r.y, w: cw, h: r.h, items: items.slice(0, half), size, color: d.text, marker: d.marker, markerColor: d.accent, lh: 1.5, gap: 8 },
      { t: 'list', x: r.x, y: r.y, w: cw, h: r.h, items: items.slice(half), size, color: d.text, marker: d.marker, markerColor: d.accent, lh: 1.5, gap: 8 },
    ];
  }
  return [{ t: 'list', x: r.x, y: r.y, w: r.w, h: r.h, items, size: fit(items.join('\n'), r.w - 0.4, r.h * 0.85, 24, 13, 1.55, false), color: d.text, marker: d.marker, markerColor: d.accent, lh: 1.55, gap: 10 }];
}

function closing(c: Ctx, r: Region): El[] {
  const { d } = c;
  const title = plain(c.slide.title);
  const th = 1.6;
  const top = r.y + Math.max(0, (r.h - th - 0.4 - c.points.length * 0.55) / 2);
  const els: El[] = [
    txt({ x: r.x, y: top, w: r.w, h: th, text: title, size: fit(title, r.w, th, 48, 26, 1.2), color: d.ink, bold: true, serif: d.serif, valign: 'bottom', lh: 1.2 }),
    { t: 'rect', x: r.x + r.w - 1.2, y: top + th + 0.2, w: 1.2, h: 0.06, fill: d.accent },
  ];
  if (c.points.length) {
    const y = top + th + 0.5;
    els.push({ t: 'list', x: r.x, y, w: r.w, h: r.y + r.h - y, items: c.points, size: fit(c.points.join('\n'), r.w - 0.4, r.y + r.h - y, 20, 12, 1.5, false), color: d.text, marker: d.marker, markerColor: d.accent, lh: 1.5, gap: 6 });
  }
  return els;
}

/** Every shape and text box of one slide, in drawing order. */
export function scene(d: SlideDesign, slides: Slide[], index: number): El[] {
  const c = context(d, slides, index);
  if (c.kind === 'cover') return d.cover(c);
  const { els, body: region } = d.page(c);
  if (c.kind === 'closing') return [...els, ...closing(c, region)];
  const h = heading(c, region);
  return [...els, ...h.els, ...body(c, h.rest)];
}

/* ---------- line art ---------- */

const range = (n: number) => Array.from({ length: n }, (_, i) => i);
const xEdge = (y: number, top: number, bottom: number) => top + ((bottom - top) * y) / H;

function waves(x0: number, y0: number, w: number, rows: number, step: number, color: string, amp = 0.16): El[] {
  return range(rows).map(k => ({
    t: 'poly' as const,
    open: true,
    line: color,
    lw: 1,
    pts: range(25).map(i => {
      const x = x0 + (w * i) / 24;
      return [x, y0 + k * step + amp * Math.sin(x * 1.25 + k * 0.55) + amp * 0.55 * Math.sin(x * 2.7 + k * 1.1)] as Pt;
    }),
  }));
}

/** A footer line with the deck's name and the page number. */
function runningFoot(c: Ctx, y: number, color: string, x0 = 0.7, x1 = W - 0.7): El[] {
  return [
    txt({ x: x1 - 7, y, w: 7, h: 0.3, text: c.deck, size: 10, color }),
    txt({ x: x0, y, w: 1.6, h: 0.3, text: c.page, size: 10, color, align: 'left' }),
  ];
}

/* ---------- the designs ---------- */

const M = 0.7;

export const SLIDE_DESIGNS: SlideDesign[] = [
  {
    id: 'ledger', name: 'تقرير الأداء', use: 'للتقارير الفصلية والسنوية',
    name_en: 'Performance report', use_en: 'For quarterly and annual reports',
    bg: '#F5F0E8', ink: '#2A1A18', text: '#3D2C28', muted: '#85756B', accent: '#8E1B2E', rule: '#D6C9BA', surface: '#EDE4D8',
    serif: true, stat: 'rule', statValue: '#2A1A18', column: 'topline', marker: 'square',
    cover: c => {
      const { d } = c;
      const cx = 2.95, cy = 3.75;
      const rings = [0.35, 0.8, 1.3, 1.85, 2.4, 2.95];
      const stack = coverStack(c, { x: 6.5, w: W - M - 6.5, kickerY: 0.75, titleY: 1.35, titleH: 2.2 });
      return [
        ...rings.map(r => ({ t: 'ellipse' as const, x: cx - r, y: cy - r, w: r * 2, h: r * 2, line: d.rule, lw: 0.75 })),
        { t: 'line', x1: 0.3, y1: cy, x2: 5.6, y2: cy, color: d.rule, lw: 0.5 },
        { t: 'line', x1: cx, y1: 0.55, x2: cx, y2: 6.95, color: d.rule, lw: 0.5 },
        ...[[1.3, 0], [0.8, 2.3], [1.85, 4.0], [2.4, 5.5]].map(([r, a]) => ({ t: 'ellipse' as const, x: cx + r * Math.cos(a) - 0.07, y: cy - r * Math.sin(a) - 0.07, w: 0.14, h: 0.14, fill: d.accent })),
        { t: 'line', x1: 6.05, y1: 0.7, x2: 6.05, y2: 6.8, color: d.accent, lw: 1.25 },
        ...stack.els,
        ...statsRow(c, { x: 6.5, y: Math.max(stack.end + 0.45, 5.0), w: W - M - 6.5, h: 1.45 }),
      ];
    },
    page: c => ({
      els: [
        ...[0.7, 1.2, 1.7].map(r => ({ t: 'ellipse' as const, x: -r, y: -r, w: r * 2, h: r * 2, line: c.d.rule, lw: 0.75 })),
        txt({ x: W - M - 8, y: 0.38, w: 8, h: 0.3, text: c.deck, size: 10, color: c.d.accent, bold: true }),
        txt({ x: M, y: 6.95, w: 1.6, h: 0.3, text: c.page, size: 10, color: c.d.muted, align: 'left' }),
      ],
      body: { x: M + 0.3, y: 0.8, w: W - 2 * M - 0.3, h: 5.95 },
    }),
  },
  {
    id: 'wayfinding', name: 'المسار الأزرق', use: 'للجهات والخدمات والمراجعات',
    name_en: 'Blue route', use_en: 'For government services and reviews',
    bg: '#FFFFFF', ink: '#0F2A66', text: '#2A3A5C', muted: '#64739A', accent: '#1F56E0', rule: '#D5DDEE', surface: '#F1F4FB',
    serif: false, stat: 'topline', statValue: '#0F2A66', column: 'card', marker: 'square',
    cover: c => {
      const { d } = c;
      const stack = coverStack(c, { x: 5.4, w: W - M - 5.4, kickerY: 0.85, titleY: 1.4, titleH: 2.3, max: 48 });
      return [
        { t: 'poly', pts: [[0, 0], [2.3, 0], [0, 3.1]], fill: d.accent },
        { t: 'poly', open: true, pts: [[3.9, -0.1], [1.2, 3.75], [3.9, 7.6]], line: d.accent, lw: 10 },
        { t: 'poly', open: true, pts: [[4.75, -0.1], [2.05, 3.75], [4.75, 7.6]], line: d.accent, lw: 1.5 },
        { t: 'poly', pts: [[0, 7.5], [1.4, 7.5], [0, 5.6]], fill: '#CFDCFA' },
        { t: 'rect', x: W - M - 0.6, y: 0.6, w: 0.6, h: 0.06, fill: d.accent },
        ...stack.els,
        ...statsRow(c, { x: 5.4, y: Math.max(stack.end + 0.5, 5.05), w: W - M - 5.4, h: 1.55 }),
        txt({ x: M, y: 6.95, w: 1.6, h: 0.3, text: c.page, size: 10, color: d.muted, align: 'left' }),
      ];
    },
    page: c => ({
      els: [
        { t: 'rect', x: W - M - 0.6, y: 0.45, w: 0.6, h: 0.06, fill: c.d.accent },
        { t: 'poly', open: true, pts: [[0.95, 6.55], [0.6, 6.95], [0.95, 7.35]], line: c.d.accent, lw: 2.5 },
        { t: 'poly', open: true, pts: [[1.3, 6.55], [0.95, 6.95], [1.3, 7.35]], line: c.d.rule, lw: 2.5 },
        ...runningFoot(c, 6.95, c.d.muted, 1.6),
      ],
      body: { x: M, y: 0.7, w: W - 2 * M, h: 5.95 },
    }),
  },
  {
    id: 'redblack', name: 'الأحمر والأسود', use: 'لخطط الأعمال والتشغيل',
    name_en: 'Red and black', use_en: 'For business and operating plans',
    bg: '#151518', ink: '#FFFFFF', text: '#D9D9DE', muted: '#8E8E98', accent: '#E5483C', rule: '#34343A', surface: '#202026',
    serif: false, stat: 'slash', statValue: '#E5483C', column: 'card', marker: 'dash',
    cover: c => {
      const { d } = c;
      const stack = coverStack(c, { x: 6.3, w: W - M - 6.3, kickerY: 0.85, titleY: 1.45, titleH: 2.3, max: 48 }, { sub: d.muted });
      return [
        { t: 'poly', pts: [[0, 0], [5.6, 0], [3.2, H], [0, H]], fill: d.surface },
        { t: 'poly', pts: [[5.6, 0], [6.05, 0], [3.65, H], [3.2, H]], fill: d.accent },
        { t: 'poly', pts: [[0, 0], [2.6, 0], [1.9, 1.9], [0, 1.9]], fill: d.accent },
        ...range(6).map(i => ({ t: 'line' as const, x1: 1.0 + i * 0.32, y1: 5.9, x2: 0.6 + i * 0.32, y2: 6.9, color: '#4A4A52', lw: 1.5 })),
        ...stack.els,
        ...statsRow(c, { x: 6.3, y: Math.max(stack.end + 0.5, 5.05), w: W - M - 6.3, h: 1.5 }),
      ];
    },
    page: c => ({
      els: [
        { t: 'poly', pts: [[0, 0], [1.7, 0], [1.25, 0.55], [0, 0.55]], fill: c.d.accent },
        ...runningFoot(c, 6.95, c.d.muted),
      ],
      body: { x: M, y: 0.75, w: W - 2 * M, h: 5.95 },
    }),
  },
  {
    id: 'magazine', name: 'المجلة', use: 'للتسويق والتقارير العامة',
    name_en: 'Magazine', use_en: 'For marketing and general reports',
    bg: '#F1ECE2', ink: '#161616', text: '#2E2B27', muted: '#6E675D', accent: '#C8372A', rule: '#CFC6B6', surface: '#E8E1D3',
    serif: false, stat: 'rule', statValue: '#161616', column: 'topline', marker: 'square',
    cover: c => {
      const { d } = c;
      const x = 5.5, w = W - M - x;
      const title = plain(c.slide.title);
      const [subtitle, ...meta] = c.rest;
      const kicker = meta.length ? meta.join('  |  ') : `عرض تقديمي ${c.year}`;
      const size = fit(title, w, 2.6, 54, 28, 1.15);
      const els: El[] = [
        { t: 'rect', x: 0, y: 0, w: 4.9, h: 6.75, fill: '#DCE1E3' },
        { t: 'ellipse', x: 3.2, y: 0.8, w: 0.75, h: 0.75, fill: '#F2C230' },
        { t: 'poly', pts: [[0, 4.2], [1.0, 2.6], [1.7, 3.2], [2.7, 1.7], [3.8, 3.0], [4.9, 2.3], [4.9, 6.75], [0, 6.75]], fill: '#A3ABAF' },
        { t: 'poly', pts: [[0, 5.0], [1.3, 3.9], [2.4, 4.6], [3.6, 3.5], [4.9, 4.4], [4.9, 6.75], [0, 6.75]], fill: '#6F787E' },
        { t: 'poly', pts: [[0, 6.0], [1.8, 5.1], [3.2, 5.7], [4.9, 5.0], [4.9, 6.75], [0, 6.75]], fill: '#434B51' },
        { t: 'rect', x: x + w - 0.45, y: 0.62, w: 0.45, h: 0.05, fill: d.accent },
        txt({ x, y: 0.45, w: w - 0.6, h: 0.35, text: kicker, size: 11, color: d.accent, bold: true }),
        txt({ x, y: 1.05, w, h: 2.6, text: title, size, color: d.ink, bold: true, valign: 'bottom', lh: 1.15 }),
      ];
      let end = 3.65;
      if (subtitle) {
        const sw = Math.min(w, (subtitle.length * 14 * 0.52) / 72 + 0.5);
        els.push(txt({ x: x + w - sw, y: end + 0.3, w: sw, h: 0.5, text: subtitle, size: fit(subtitle, sw - 0.3, 0.4, 14, 10, 1.2), color: '#161616', bold: true, fill: '#F2C230', pad: 0.12, valign: 'middle' }));
        end += 0.8;
      }
      els.push(...statsRow(c, { x, y: Math.max(end + 0.4, 4.9), w, h: 1.4 }));
      els.push({ t: 'rect', x: 0, y: 6.75, w: W, h: 0.75, fill: '#161616' });
      els.push(...runningFoot({ ...c, deck: kicker }, 6.97, '#E9E4DA'));
      return els;
    },
    page: c => ({
      els: [
        { t: 'rect', x: W - M - 0.45, y: 0.52, w: 0.45, h: 0.05, fill: c.d.accent },
        txt({ x: W - M - 8.6, y: 0.37, w: 8, h: 0.3, text: c.deck, size: 10, color: c.d.accent, bold: true }),
        { t: 'rect', x: 0, y: 7.0, w: W, h: 0.5, fill: '#161616' },
        ...runningFoot(c, 7.1, '#E9E4DA'),
      ],
      body: { x: M, y: 0.8, w: W - 2 * M, h: 5.95 },
    }),
  },
  {
    id: 'dunes', name: 'الكثبان', use: 'للمبادرات والأثر المجتمعي',
    name_en: 'Dunes', use_en: 'For initiatives and community impact',
    bg: '#FFFFFF', ink: '#17324D', text: '#2B4157', muted: '#5C6F83', accent: '#2F7FC1', rule: '#D3E0EC', surface: '#EEF5FB',
    serif: false, stat: 'rule', statValue: '#17324D', column: 'topline', marker: 'dot',
    cover: c => {
      const { d } = c;
      const stack = coverStack(c, { x: 5.3, w: W - M - 5.3, kickerY: 0.85, titleY: 1.4, titleH: 2.4, max: 50 });
      const band = 6.0;
      return [
        { t: 'rect', x: 0, y: 0, w: 4.7, h: band, fill: '#E3EFF9' },
        ...waves(0, 0.35, 4.7, 13, 0.43, '#A9CBEA'),
        { t: 'rect', x: 0, y: band, w: W, h: H - band, fill: '#F2C94C' },
        ...stack.els,
        ...(c.stats.length
          ? statsRow(c, { x: 5.3, y: band + 0.15, w: W - M - 5.3, h: 1.2 }, { value: '#17324D', label: '#3D3A2A', max: 34 })
          : [txt({ x: 5.3, y: band + 0.45, w: W - M - 5.3, h: 0.4, text: c.deck, size: 12, color: '#3D3A2A' })]),
      ];
    },
    page: c => ({
      els: [
        { t: 'rect', x: 0, y: 0, w: 2.2, h: 1.3, fill: '#E3EFF9' },
        ...waves(0, 0.2, 2.2, 3, 0.4, '#A9CBEA', 0.1),
        { t: 'rect', x: 0, y: H - 0.16, w: W, h: 0.16, fill: '#F2C94C' },
        ...runningFoot(c, 6.9, c.d.muted),
      ],
      body: { x: M, y: 0.75, w: W - 2 * M - 0.0, h: 5.9 },
    }),
  },
  {
    id: 'ebony', name: 'الأبنوس', use: 'للاستثمار والاستراتيجية',
    name_en: 'Ebony', use_en: 'For investment and strategy',
    bg: '#ECEBE8', ink: '#1C1C1E', text: '#33332F', muted: '#74736E', accent: '#A8843A', rule: '#C9C6BE', surface: '#E2E0DB',
    serif: true, stat: 'rule', statValue: '#A8843A', column: 'rule', marker: 'dash',
    cover: c => {
      const { d } = c;
      const e = (y: number) => xEdge(y, 5.0, 3.0);
      const stack = coverStack(c, { x: 5.9, w: W - M - 5.9, kickerY: 0.85, titleY: 1.4, titleH: 2.3, max: 50 }, { kicker: d.muted });
      return [
        { t: 'poly', pts: [[0, 0], [5.0, 0], [3.0, H], [0, H]], fill: '#26282C' },
        { t: 'poly', pts: [[0, 4.6], [1.0, 3.5], [1.9, 4.1], [3.0, 2.9], [e(3.4), 3.4], [3.0, H], [0, H]], fill: '#3A3D43' },
        { t: 'poly', pts: [[0, 5.6], [1.2, 4.9], [2.3, 5.4], [e(5.0), 5.0], [3.0, H], [0, H]], fill: '#50545B' },
        { t: 'line', x1: 5.0, y1: 0, x2: 3.0, y2: H, color: d.accent, lw: 1.5 },
        ...stack.els,
        { t: 'line', x1: 5.9, y1: Math.max(stack.end + 0.3, 4.75), x2: W - M, y2: Math.max(stack.end + 0.3, 4.75), color: d.rule, lw: 0.75 },
        ...statsRow(c, { x: 5.9, y: Math.max(stack.end + 0.5, 4.95), w: W - M - 5.9, h: 1.5 }, { max: 50 }),
      ];
    },
    page: c => ({
      els: [
        { t: 'poly', pts: [[0, 0], [1.1, 0], [0.7, 1.5], [0, 1.5]], fill: '#26282C' },
        { t: 'line', x1: 1.1, y1: 0, x2: 0.7, y2: 1.5, color: c.d.accent, lw: 1.25 },
        ...runningFoot(c, 6.95, c.d.muted, 1.4),
      ],
      body: { x: M + 0.9, y: 0.7, w: W - 2 * M - 0.9, h: 6.0 },
    }),
  },
  {
    id: 'moss', name: 'أخضر الطحلب', use: 'للتحول والتدريب',
    name_en: 'Moss green', use_en: 'For transformation and training',
    bg: '#FFFFFF', ink: '#1E3A2B', text: '#2F4A3B', muted: '#6D7E73', accent: '#2E7D4F', rule: '#CFDDD3', surface: '#F1F6F2',
    serif: true, stat: 'rule', statValue: '#2E7D4F', column: 'topline', marker: 'dot',
    cover: c => {
      const { d } = c;
      const curve = (shift: number, amp: number) => range(31).map(i => {
        const y = 0.9 + (5.95 * i) / 30;
        return [2.4 + shift + amp * Math.sin(y * 1.1 + shift) + 0.25 * Math.sin(y * 2.6), y] as Pt;
      });
      const stack = coverStack(c, { x: 5.2, w: W - 0.9 - 5.2, kickerY: 1.05, titleY: 1.55, titleH: 2.2, max: 44 }, { title: d.accent });
      return [
        { t: 'rect', x: 0.3, y: 0.3, w: W - 0.6, h: H - 0.6, line: d.rule, lw: 0.75 },
        { t: 'line', x1: 0.3, y1: 0.8, x2: W - 0.3, y2: 0.8, color: d.rule, lw: 0.75 },
        txt({ x: W - 0.6 - 6, y: 0.43, w: 6, h: 0.3, text: c.deck, size: 9, color: d.muted }),
        txt({ x: 0.6, y: 0.43, w: 2, h: 0.3, text: c.year, size: 9, color: d.muted, align: 'left' }),
        { t: 'rect', x: 0.31, y: 0.81, w: 4.3, h: H - 1.12, fill: d.surface },
        { t: 'poly', open: true, pts: curve(-0.9, 0.5), line: d.rule, lw: 1 },
        { t: 'poly', open: true, pts: curve(0.7, 0.4), line: d.rule, lw: 1 },
        { t: 'poly', open: true, pts: curve(0, 0.6), line: d.accent, lw: 2.25 },
        ...stack.els,
        ...statsRow(c, { x: 5.2, y: Math.max(stack.end + 0.45, 4.95), w: W - 0.9 - 5.2, h: 1.45 }),
      ];
    },
    page: c => ({
      els: [
        { t: 'rect', x: 0.3, y: 0.3, w: W - 0.6, h: H - 0.6, line: c.d.rule, lw: 0.75 },
        { t: 'line', x1: 0.3, y1: 0.8, x2: W - 0.3, y2: 0.8, color: c.d.rule, lw: 0.75 },
        txt({ x: W - 0.6 - 7, y: 0.43, w: 7, h: 0.3, text: c.deck, size: 9, color: c.d.muted }),
        txt({ x: 0.6, y: 0.43, w: 2, h: 0.3, text: c.page, size: 9, color: c.d.muted, align: 'left' }),
      ],
      body: { x: 0.9, y: 1.05, w: W - 1.8, h: 5.85 },
    }),
  },
  {
    id: 'navy', name: 'الليل الأزرق', use: 'للتدريب والعروض التقنية',
    name_en: 'Midnight blue', use_en: 'For training and technical talks',
    bg: '#0E1A2B', ink: '#FFFFFF', text: '#C9D4E4', muted: '#7F8DA3', accent: '#5AA9FF', rule: '#22344D', surface: '#14243A',
    serif: false, stat: 'topline', statValue: '#5AA9FF', column: 'card', marker: 'square',
    cover: c => {
      const { d } = c;
      const frame: El[] = [
        { t: 'rect', x: 0.35, y: 0.35, w: W - 0.7, h: H - 0.7, line: d.rule, lw: 0.75 },
        { t: 'line', x1: 0.35, y1: 0.9, x2: W - 0.35, y2: 0.9, color: d.rule, lw: 0.75 },
        { t: 'line', x1: 0.35, y1: 6.6, x2: W - 0.35, y2: 6.6, color: d.rule, lw: 0.75 },
        txt({ x: W - 0.65 - 6, y: 0.5, w: 6, h: 0.3, text: `عرض تقديمي ${c.year}`, size: 9, color: d.muted }),
        txt({ x: W - 0.65 - 8, y: 6.75, w: 8, h: 0.3, text: c.rest.slice(1).join('  |  '), size: 9, color: d.muted }),
      ];
      const title = plain(c.slide.title);
      const tx = c.stats.length ? 5.3 : 1.2;
      const tw = W - 0.95 - tx;
      const els: El[] = [
        ...frame,
        txt({ x: tx, y: 1.5, w: tw, h: 2.6, text: title, size: fit(title, tw, 2.6, 44, 24, 1.2), color: d.ink, bold: true, valign: 'bottom', lh: 1.2 }),
      ];
      if (c.rest[0]) els.push(txt({ x: tx, y: 4.3, w: tw, h: 1.0, text: c.rest[0], size: fit(c.rest[0], tw, 1.0, 22, 13, 1.3), color: d.accent, bold: true, lh: 1.3 }));
      if (c.stats.length) {
        const rowH = Math.min(1.2, 4.6 / c.stats.length);
        els.push({ t: 'line', x1: 4.6, y1: 1.3, x2: 4.6, y2: 6.2, color: d.rule, lw: 0.75 });
        c.stats.forEach((s, i) => {
          const y = 1.4 + i * rowH;
          els.push(txt({ x: 0.9, y, w: 3.4, h: rowH * 0.55, text: s.value, size: fit(s.value, 3.4, rowH * 0.55, 30, 14, 1.1), color: d.accent, bold: true, valign: 'bottom', lh: 1.1 }));
          els.push(txt({ x: 0.9, y: y + rowH * 0.57, w: 3.4, h: rowH * 0.38, text: s.label, size: fit(s.label, 3.4, rowH * 0.38, 12, 8, 1.25, false), color: d.muted, lh: 1.25 }));
          if (i < c.stats.length - 1) els.push({ t: 'line', x1: 0.9, y1: y + rowH - 0.03, x2: 4.3, y2: y + rowH - 0.03, color: d.rule, lw: 0.75 });
        });
      }
      return els;
    },
    page: c => ({
      els: [
        { t: 'rect', x: 0.35, y: 0.35, w: W - 0.7, h: H - 0.7, line: c.d.rule, lw: 0.75 },
        { t: 'line', x1: 0.35, y1: 0.9, x2: W - 0.35, y2: 0.9, color: c.d.rule, lw: 0.75 },
        txt({ x: W - 0.65 - 7, y: 0.5, w: 7, h: 0.3, text: c.deck, size: 9, color: c.d.muted }),
        txt({ x: 0.65, y: 0.5, w: 2, h: 0.3, text: c.page, size: 9, color: c.d.muted, align: 'left' }),
      ],
      body: { x: 0.95, y: 1.15, w: W - 1.9, h: 5.8 },
    }),
  },
  {
    id: 'sadu', name: 'السدو', use: 'للهوية والتراث والفعاليات',
    name_en: 'Sadu', use_en: 'For identity, heritage and events',
    bg: '#FAF6EF', ink: '#241512', text: '#3B2A24', muted: '#7D6A5E', accent: '#8C1C24', rule: '#E2D6C6', surface: '#F2E9DC',
    serif: true, stat: 'rule', statValue: '#8C1C24', column: 'topline', marker: 'square',
    cover: c => {
      const { d } = c;
      const stack = coverStack(c, { x: 3.0, w: W - M - 3.0, kickerY: 0.85, titleY: 1.4, titleH: 2.4, max: 50 });
      return [
        ...saduBand(0, 2.1, d.accent),
        ...stack.els,
        ...statsRow(c, { x: 3.0, y: Math.max(stack.end + 0.5, 5.0), w: W - M - 3.0, h: 1.5 }),
      ];
    },
    page: c => ({
      els: [
        ...saduStrip(0, W, 0.38, c.d.accent),
        ...runningFoot(c, 6.95, c.d.muted),
      ],
      body: { x: M, y: 0.75, w: W - 2 * M, h: 5.95 },
    }),
  },
  {
    id: 'aqua', name: 'الفيروزي', use: 'للمبادرات والخدمات الصحية',
    name_en: 'Turquoise', use_en: 'For initiatives and health services',
    bg: '#F4FAF9', ink: '#0D3B3A', text: '#28504E', muted: '#5F7F7C', accent: '#0E8C86', rule: '#CFE6E3', surface: '#E3F3F1',
    serif: false, stat: 'topline', statValue: '#0E8C86', column: 'card', marker: 'dot',
    cover: c => {
      const { d } = c;
      const stack = coverStack(c, { x: 5.6, w: W - M - 5.6, kickerY: 0.85, titleY: 1.4, titleH: 2.4, max: 50 });
      return [
        { t: 'ellipse', x: -2.4, y: 1.6, w: 7.2, h: 7.2, fill: '#BFE6E2' },
        { t: 'ellipse', x: 2.7, y: 0.75, w: 1.7, h: 1.7, fill: d.accent },
        { t: 'ellipse', x: 0.9, y: 2.6, w: 2.6, h: 2.6, line: '#FFFFFF', lw: 2 },
        ...range(20).map(i => ({ t: 'ellipse' as const, x: 0.55 + (i % 5) * 0.32, y: 0.55 + Math.floor(i / 5) * 0.32, w: 0.08, h: 0.08, fill: d.accent })),
        ...stack.els,
        ...statsRow(c, { x: 5.6, y: Math.max(stack.end + 0.5, 5.0), w: W - M - 5.6, h: 1.55 }),
      ];
    },
    page: c => ({
      els: [
        { t: 'ellipse', x: -1.2, y: 6.2, w: 2.6, h: 2.6, fill: '#BFE6E2' },
        { t: 'ellipse', x: W - M - 0.22, y: 0.42, w: 0.22, h: 0.22, fill: c.d.accent },
        ...runningFoot(c, 6.95, c.d.muted, 1.7),
      ],
      body: { x: M, y: 0.75, w: W - 2 * M, h: 5.95 },
    }),
  },
  {
    id: 'blueprint', name: 'المخطط الهندسي', use: 'للمشاريع والبنية والتقنية',
    name_en: 'Blueprint', use_en: 'For projects, infrastructure and tech',
    bg: '#0C2D4F', ink: '#FFFFFF', text: '#CFE0F2', muted: '#86A3C2', accent: '#F5B83D', rule: '#21507E', surface: '#123A62',
    serif: false, stat: 'topline', statValue: '#F5B83D', column: 'card', marker: 'square',
    cover: c => {
      const { d } = c;
      const stack = coverStack(c, { x: 5.6, w: W - M - 5.6, kickerY: 0.85, titleY: 1.4, titleH: 2.4, max: 48 }, { sub: d.text });
      const cx = 2.6, cy = 3.6;
      return [
        ...grid('#164270'),
        { t: 'ellipse', x: cx - 1.9, y: cy - 1.9, w: 3.8, h: 3.8, line: '#E8F1FB', lw: 1.25 },
        { t: 'ellipse', x: cx - 1.1, y: cy - 1.1, w: 2.2, h: 2.2, line: d.accent, lw: 1.5 },
        { t: 'line', x1: cx - 2.4, y1: cy, x2: cx + 2.4, y2: cy, color: '#E8F1FB', lw: 0.75 },
        { t: 'line', x1: cx, y1: cy - 2.4, x2: cx, y2: cy + 2.4, color: '#E8F1FB', lw: 0.75 },
        { t: 'line', x1: 0.7, y1: 6.5, x2: 4.5, y2: 6.5, color: d.accent, lw: 1 },
        ...range(9).map(i => ({ t: 'line' as const, x1: 0.7 + i * 0.475, y1: 6.38, x2: 0.7 + i * 0.475, y2: 6.62, color: d.accent, lw: 1 })),
        ...stack.els,
        ...statsRow(c, { x: 5.6, y: Math.max(stack.end + 0.5, 5.0), w: W - M - 5.6, h: 1.5 }),
      ];
    },
    page: c => ({
      els: [
        ...grid('#11385F'),
        { t: 'rect', x: W - M - 0.5, y: 0.42, w: 0.5, h: 0.06, fill: c.d.accent },
        ...runningFoot(c, 6.95, c.d.muted),
      ],
      body: { x: M, y: 0.7, w: W - 2 * M, h: 6.0 },
    }),
  },
  {
    id: 'coral', name: 'المرجان', use: 'للعلامات التجارية وإطلاق المنتجات',
    name_en: 'Coral', use_en: 'For brands and product launches',
    bg: '#FFF8F3', ink: '#2B1712', text: '#45302A', muted: '#8A7268', accent: '#E2553F', rule: '#F0DCD2', surface: '#FBEAE1',
    serif: false, stat: 'slash', statValue: '#E2553F', column: 'rule', marker: 'dash',
    cover: c => {
      const { d } = c;
      const stack = coverStack(c, { x: 5.6, w: W - M - 5.6, kickerY: 0.85, titleY: 1.4, titleH: 2.4, max: 50 });
      return [
        { t: 'rect', x: 0, y: 0, w: 4.8, h: H, fill: d.accent },
        txt({ x: 0.5, y: 4.4, w: 4.0, h: 2.3, text: c.year, size: 110, color: '#FFFFFF', bold: true, align: 'left', valign: 'bottom', lh: 1 }),
        { t: 'line', x1: 0.55, y1: 0.7, x2: 1.8, y2: 0.7, color: '#FFFFFF', lw: 2 },
        { t: 'ellipse', x: 3.6, y: 0.5, w: 0.6, h: 0.6, line: '#FFFFFF', lw: 1.5 },
        ...stack.els,
        ...statsRow(c, { x: 5.6, y: Math.max(stack.end + 0.5, 5.0), w: W - M - 5.6, h: 1.5 }),
      ];
    },
    page: c => ({
      els: [
        { t: 'rect', x: 0, y: 0, w: 0.22, h: H, fill: c.d.accent },
        ...runningFoot(c, 6.95, c.d.muted, 0.7),
      ],
      body: { x: M, y: 0.7, w: W - 2 * M, h: 6.0 },
    }),
  },
  {
    id: 'ink', name: 'الحبر', use: 'للعروض الرسمية المختصرة',
    name_en: 'Ink', use_en: 'For short formal presentations',
    bg: '#FFFFFF', ink: '#0A0A0A', text: '#262626', muted: '#6B6B6B', accent: '#0A0A0A', rule: '#DADADA', surface: '#F3F3F3',
    serif: false, stat: 'rule', statValue: '#0A0A0A', column: 'topline', marker: 'square',
    cover: c => {
      const { d } = c;
      const stack = coverStack(c, { x: 5.4, w: W - M - 5.4, kickerY: 0.95, titleY: 1.5, titleH: 2.4, max: 52 }, { kicker: d.muted });
      return [
        { t: 'rect', x: 0, y: 0, w: W, h: 0.28, fill: d.ink },
        txt({ x: 0.4, y: 0.9, w: 4.8, h: 3.4, text: c.year.slice(2), size: 220, color: '#EFEFEF', bold: true, align: 'left', valign: 'top', lh: 1 }),
        { t: 'line', x1: 0.7, y1: 6.7, x2: 4.6, y2: 6.7, color: d.ink, lw: 3 },
        ...stack.els,
        ...statsRow(c, { x: 5.4, y: Math.max(stack.end + 0.5, 5.0), w: W - M - 5.4, h: 1.5 }),
      ];
    },
    page: c => ({
      els: [
        { t: 'rect', x: 0, y: 0, w: W, h: 0.12, fill: c.d.ink },
        txt({ x: M, y: 0.45, w: 2.5, h: 1.1, text: pad2(c.index + 1), size: 54, color: '#E6E6E6', bold: true, align: 'left', valign: 'top', lh: 1 }),
        ...runningFoot(c, 6.95, c.d.muted),
      ],
      body: { x: M + 2.2, y: 0.7, w: W - 2 * M - 2.2, h: 6.0 },
    }),
  },
  {
    id: 'lulu', name: 'اللؤلؤ', use: 'للشركات والعروض التعريفية',
    name_en: 'Pearl', use_en: 'For company profiles and introductions',
    bg: '#F6F3F9', ink: '#2A1F3D', text: '#3E3452', muted: '#776D88', accent: '#6B4FA0', rule: '#DCD3E8', surface: '#EDE7F4',
    serif: true, stat: 'rule', statValue: '#6B4FA0', column: 'card', marker: 'dot',
    cover: c => {
      const { d } = c;
      const stack = coverStack(c, { x: 5.4, w: W - M - 5.4, kickerY: 0.85, titleY: 1.4, titleH: 2.4, max: 50 });
      return [
        ...[1.4, 2.3, 3.2, 4.1, 5.0, 5.9].map((r, i) => ({ t: 'ellipse' as const, x: -r, y: H - r, w: r * 2, h: r * 2, line: i === 3 ? d.accent : d.rule, lw: i === 3 ? 1.5 : 1 })),
        { t: 'ellipse', x: 2.6, y: 1.3, w: 0.95, h: 0.95, fill: '#FFFFFF', line: d.rule, lw: 1 },
        { t: 'ellipse', x: 2.82, y: 1.48, w: 0.28, h: 0.2, fill: '#F0EAF7' },
        ...stack.els,
        ...statsRow(c, { x: 5.4, y: Math.max(stack.end + 0.5, 5.0), w: W - M - 5.4, h: 1.5 }),
      ];
    },
    page: c => ({
      els: [
        ...[0.8, 1.4, 2.0].map(r => ({ t: 'ellipse' as const, x: -r, y: H - r, w: r * 2, h: r * 2, line: c.d.rule, lw: 1 })),
        ...runningFoot(c, 6.95, c.d.muted, 2.3),
      ],
      body: { x: M, y: 0.7, w: W - 2 * M, h: 5.95 },
    }),
  },
];

/** Al Sadu weaving: a vertical band of diamonds and teeth between two thread lines. */
function saduBand(x: number, w: number, color: string): El[] {
  const cx = x + w / 2;
  const els: El[] = [{ t: 'rect', x, y: 0, w, h: H, fill: color }];
  els.push({ t: 'line', x1: x + 0.18, y1: 0, x2: x + 0.18, y2: H, color: '#F3E6D2', lw: 1 });
  els.push({ t: 'line', x1: x + w - 0.18, y1: 0, x2: x + w - 0.18, y2: H, color: '#F3E6D2', lw: 1 });
  for (let y = 0.45; y < H; y += 1.0) {
    els.push({ t: 'poly', pts: [[cx, y - 0.42], [cx + 0.55, y], [cx, y + 0.42], [cx - 0.55, y]], fill: '#F3E6D2' });
    els.push({ t: 'poly', pts: [[cx, y - 0.2], [cx + 0.26, y], [cx, y + 0.2], [cx - 0.26, y]], fill: '#241512' });
    els.push({ t: 'poly', pts: [[x + 0.18, y + 0.5], [x + 0.42, y + 0.3], [x + 0.42, y + 0.7]], fill: '#F3E6D2' });
    els.push({ t: 'poly', pts: [[x + w - 0.18, y + 0.5], [x + w - 0.42, y + 0.3], [x + w - 0.42, y + 0.7]], fill: '#F3E6D2' });
  }
  return els;
}

/** The same weaving as a thin strip across the top of a page. */
function saduStrip(x: number, w: number, h: number, color: string): El[] {
  const els: El[] = [{ t: 'rect', x, y: 0, w, h, fill: color }];
  const step = 0.36;
  const teeth: Pt[] = [[x, h]];
  for (let i = 0; x + i * step < x + w; i++) teeth.push([x + i * step + step / 2, h - 0.16], [x + (i + 1) * step, h]);
  els.push({ t: 'poly', open: true, pts: teeth, line: '#F3E6D2', lw: 1 });
  return els;
}

/** A drafting grid over the whole slide. */
function grid(color: string): El[] {
  const els: El[] = [];
  for (let x = 0.5; x < W; x += 0.5) els.push({ t: 'line', x1: x, y1: 0, x2: x, y2: H, color, lw: 0.5 });
  for (let y = 0.5; y < H; y += 0.5) els.push({ t: 'line', x1: 0, y1: y, x2: W, y2: y, color, lw: 0.5 });
  return els;
}

/* ---------- designs on photographs ---------- */

/*
 * Covers set on photographs made for Najem with Runway (public/assets/designs/*.jpg, 1920 × 1080).
 * The text sits on the calm side of each picture, over a fade in the design's own colour, so it
 * stays readable; inner slides keep a strip of the same picture beside the content.
 */
type Side = 'left' | 'right' | 'top';
interface Photo {
  id: string; name: string; use: string; name_en: string; use_en: string;
  src: string; side: Side; dark: boolean;
  bg: string; ink: string; text: string; muted: string; accent: string; rule: string; surface: string;
  serif?: boolean;
  /** A near-solid band behind the text, for busy pictures; the fade starts after it. */
  panel?: boolean;
}

const PHOTOS: Photo[] = [
  {
    id: 'horizon', name: 'الأفق', use: 'للرؤية والخطط الاستراتيجية', name_en: 'Horizon', use_en: 'For vision and strategic plans',
    src: '/assets/designs/skyline.jpg', side: 'top', dark: true,
    bg: '#14161F', ink: '#FFFFFF', text: '#DAD5CE', muted: '#9C96A2', accent: '#E3B36B', rule: '#2D303C', surface: '#1C1F2A',
  },
  {
    id: 'waterfront', name: 'الواجهة البحرية', use: 'للشركات والمشاريع العقارية', name_en: 'Waterfront', use_en: 'For companies and real estate projects',
    src: '/assets/designs/lavender.jpg', side: 'right', dark: false,
    bg: '#F7F4FB', ink: '#2B2140', text: '#463C5A', muted: '#7A7090', accent: '#6F4FC2', rule: '#E2DAEE', surface: '#EFE9F7',
  },
  {
    id: 'executive', name: 'المكتب التنفيذي', use: 'للقيادة ومجالس الإدارة', name_en: 'Executive office', use_en: 'For leadership and board meetings',
    src: '/assets/designs/office.jpg', side: 'left', dark: true, serif: true,
    bg: '#121012', ink: '#FFFFFF', text: '#DAD3CC', muted: '#988E86', accent: '#E0A458', rule: '#2E2925', surface: '#1C1917',
  },
  {
    id: 'command', name: 'مركز القيادة', use: 'للذكاء الاصطناعي والتحول الرقمي', name_en: 'Command centre', use_en: 'For AI and digital transformation',
    src: '/assets/designs/command.jpg', side: 'left', dark: true,
    bg: '#0A1220', ink: '#FFFFFF', text: '#C8D4E7', muted: '#8090A8', accent: '#4FD1E8', rule: '#1E2C44', surface: '#111C30',
  },
  {
    id: 'spheres', name: 'الكرات الزجاجية', use: 'للمنتجات والخدمات المالية', name_en: 'Glass spheres', use_en: 'For products and financial services',
    src: '/assets/designs/spheres.jpg', side: 'left', dark: false,
    bg: '#F5F8FC', ink: '#14233F', text: '#33425E', muted: '#6B7891', accent: '#2F6FD6', rule: '#DCE5F1', surface: '#EAF0F8',
  },
  {
    id: 'nightcity', name: 'المدينة ليلاً', use: 'للنتائج والتقارير التنفيذية', name_en: 'City at night', use_en: 'For results and executive reports',
    src: '/assets/designs/night.jpg', side: 'top', dark: true,
    bg: '#0B1424', ink: '#FFFFFF', text: '#CAD3E3', muted: '#808CA2', accent: '#F2B65A', rule: '#1F2C42', surface: '#122036',
  },
  {
    id: 'dawn', name: 'فجر الصحراء', use: 'للمبادرات الوطنية والسياحة', name_en: 'Desert dawn', use_en: 'For national initiatives and tourism',
    src: '/assets/designs/dawn.jpg', side: 'top', dark: false, serif: true,
    bg: '#F8F1E7', ink: '#3A2417', text: '#583F2E', muted: '#8C7462', accent: '#A85A26', rule: '#E8D9C6', surface: '#F1E5D5',
  },
  {
    id: 'capital', name: 'العاصمة', use: 'للاستثمار والشركات القابضة', name_en: 'Capital', use_en: 'For investment and holding companies',
    src: '/assets/designs/capital.jpg', side: 'left', dark: true, panel: true,
    bg: '#1E2E4D', ink: '#FFFFFF', text: '#D5DCE8', muted: '#8E9AB0', accent: '#E0566C', rule: '#33466B', surface: '#263A5E',
  },
  {
    id: 'resort', name: 'الضيافة', use: 'للفنادق والسياحة والضيافة', name_en: 'Hospitality', use_en: 'For hotels, tourism and hospitality',
    src: '/assets/designs/resort.jpg', side: 'left', dark: false, panel: true,
    bg: '#FFFFFF', ink: '#24375A', text: '#3A4660', muted: '#6F7885', accent: '#C74257', rule: '#E3E7EE', surface: '#F3F5F9',
  },
  {
    id: 'colonnade', name: 'الرواق', use: 'للعقارات والتطوير العمراني', name_en: 'Colonnade', use_en: 'For real estate and development',
    src: '/assets/designs/arches.jpg', side: 'left', dark: false, panel: true,
    bg: '#FBFBFC', ink: '#24375A', text: '#3A4660', muted: '#6F7885', accent: '#C74257', rule: '#E3E7EE', surface: '#F1F3F7',
  },
  {
    id: 'boardroom', name: 'مجلس الإدارة', use: 'للحوكمة واجتماعات المجالس', name_en: 'Boardroom', use_en: 'For governance and board meetings',
    src: '/assets/designs/boardroom.jpg', side: 'left', dark: true, panel: true,
    bg: '#1B2944', ink: '#FFFFFF', text: '#D3DAE6', muted: '#8C98AE', accent: '#E0566C', rule: '#31446A', surface: '#23365A',
  },
  {
    id: 'bronze', name: 'البرونز', use: 'للاستثمار والمالية', name_en: 'Bronze', use_en: 'For investment and finance',
    src: '/assets/designs/bronze.jpg', side: 'left', dark: true, serif: true,
    bg: '#0F0E0D', ink: '#FFFFFF', text: '#D8D1C8', muted: '#91887E', accent: '#C9A15B', rule: '#2A2724', surface: '#191715',
  },
];

/** The photographs the designs use, so a file can load them before it is built. */
export const DESIGN_IMAGES = PHOTOS.map(p => p.src);

function photoDesigns(): SlideDesign[] {
  return PHOTOS.map(p => ({
    id: p.id, name: p.name, use: p.use, name_en: p.name_en, use_en: p.use_en,
    bg: p.bg, ink: p.ink, text: p.text, muted: p.muted, accent: p.accent, rule: p.rule, surface: p.surface,
    serif: !!p.serif, stat: 'topline', statValue: p.accent, column: p.dark ? 'card' : 'topline', marker: 'dot',
    cover: c => {
      const { d } = c;
      const els: El[] = [{ t: 'image', x: 0, y: 0, w: W, h: H, src: p.src }];
      if (p.side === 'top') {
        els.push({ t: 'fade', x: 0, y: 0, w: W, h: 4.6, color: p.bg, from: p.dark ? 0.9 : 0.92, to: 0, dir: 'y' });
        const stack = coverStack(c, { x: M + 0.2, w: W - 2 * M - 0.4, kickerY: 0.7, titleY: 1.1, titleH: 1.75, max: 46 }, { title: d.ink, sub: d.text });
        els.push({ t: 'rect', x: W - M - 1.0, y: 0.55, w: 0.8, h: 0.05, fill: d.accent }, ...stack.els);
        if (c.stats.length) {
          els.push({ t: 'rect', x: 0, y: H - 1.55, w: W, h: 1.55, fill: p.bg, alpha: 0.82 });
          els.push(...statsRow(c, { x: M + 0.2, y: H - 1.35, w: W - 2 * M - 0.4, h: 1.15 }));
        }
        return els;
      }
      const tw = 5.9;
      const tx = p.side === 'left' ? M : W - M - tw;
      if (p.panel) {
        const solid = tw + M + 0.35;
        els.push(p.side === 'left'
          ? { t: 'rect', x: 0, y: 0, w: solid, h: H, fill: p.bg, alpha: 0.93 }
          : { t: 'rect', x: W - solid, y: 0, w: solid, h: H, fill: p.bg, alpha: 0.93 });
        els.push(p.side === 'left'
          ? { t: 'fade', x: solid, y: 0, w: 3.2, h: H, color: p.bg, from: 0.93, to: 0, dir: 'x' }
          : { t: 'fade', x: W - solid - 3.2, y: 0, w: 3.2, h: H, color: p.bg, from: 0, to: 0.93, dir: 'x' });
      } else {
        els.push(p.side === 'left'
          ? { t: 'fade', x: 0, y: 0, w: 8.6, h: H, color: p.bg, from: 0.94, to: 0, dir: 'x' }
          : { t: 'fade', x: W - 8.6, y: 0, w: 8.6, h: H, color: p.bg, from: 0, to: 0.94, dir: 'x' });
      }
      const stack = coverStack(c, { x: tx, w: tw, kickerY: 1.25, titleY: 1.75, titleH: 2.5, max: 44 }, { title: d.ink, sub: d.text });
      els.push({ t: 'rect', x: tx + tw - 0.8, y: 1.05, w: 0.8, h: 0.05, fill: d.accent }, ...stack.els);
      if (c.stats.length) els.push(...statsRow(c, { x: tx, y: Math.max(stack.end + 0.45, 5.15), w: tw, h: 1.4 }));
      return els;
    },
    page: c => {
      const strip = 3.0;
      return {
        els: [
          { t: 'image', x: 0, y: 0, w: strip, h: H, src: p.src },
          { t: 'fade', x: strip - 1.4, y: 0, w: 1.4, h: H, color: p.bg, from: 0, to: 1, dir: 'x' },
          { t: 'rect', x: strip + 0.55, y: 0.45, w: 0.6, h: 0.05, fill: c.d.accent },
          ...runningFoot(c, 6.95, c.d.muted, strip + 0.55),
        ],
        body: { x: strip + 0.55, y: 0.7, w: W - M - strip - 0.55, h: 5.95 },
      };
    },
  }));
}

SLIDE_DESIGNS.push(...photoDesigns(), ...drawnDesigns());

/* ---------- drawn designs in navy and crimson ---------- */

/** An arched doorway: straight sides up to the spring line, then a half circle. */
function arch(cx: number, base: number, w: number, h: number, color: string, lw: number): El {
  const r = w / 2;
  const spring = base - (h - r);
  const pts: Pt[] = [[cx - r, base], [cx - r, spring]];
  for (let i = 1; i < 24; i++) {
    const a = Math.PI - (Math.PI * i) / 24;
    pts.push([cx + r * Math.cos(a), spring - r * Math.sin(a)]);
  }
  pts.push([cx + r, spring], [cx + r, base]);
  return { t: 'poly', open: true, pts, line: color, lw };
}

function drawnDesigns(): SlideDesign[] {
  return [
    {
      id: 'archway', name: 'البوابة', use: 'للمجموعات الاستثمارية والتقارير السنوية', name_en: 'Archway', use_en: 'For investment groups and annual reports',
      bg: '#FFFFFF', ink: '#24375A', text: '#3A4660', muted: '#6F7885', accent: '#C74257', rule: '#E3E7EE', surface: '#F3F5F9',
      serif: false, stat: 'topline', statValue: '#24375A', column: 'topline', marker: 'square',
      cover: c => {
        const { d } = c;
        const panel = 4.9;
        const cx = panel / 2;
        const stack = coverStack(c, { x: panel + 0.8, w: W - M - panel - 0.8, kickerY: 1.2, titleY: 1.7, titleH: 2.4, max: 46 });
        return [
          { t: 'rect', x: 0, y: 0, w: panel, h: H, fill: d.ink },
          arch(cx, H, 4.0, 6.4, '#3A5078', 1),
          arch(cx, H, 3.2, 5.5, '#4A6290', 1),
          arch(cx, H, 2.4, 4.6, d.accent, 2),
          arch(cx, H, 1.6, 3.7, '#FFFFFF', 1.5),
          { t: 'rect', x: panel, y: 0, w: 0.08, h: H, fill: d.accent },
          { t: 'rect', x: W - M - 0.9, y: 0.95, w: 0.9, h: 0.06, fill: d.accent },
          ...stack.els,
          ...statsRow(c, { x: panel + 0.8, y: Math.max(stack.end + 0.5, 5.1), w: W - M - panel - 0.8, h: 1.45 }),
        ];
      },
      page: c => ({
        els: [
          { t: 'rect', x: 0, y: 0, w: 0.42, h: H, fill: c.d.ink },
          arch(0.21, 1.25, 0.24, 0.6, c.d.accent, 1.5),
          ...runningFoot(c, 6.95, c.d.muted, 0.9),
        ],
        body: { x: 0.9, y: 0.7, w: W - M - 0.9, h: 5.95 },
      }),
    },
    {
      id: 'portfolio', name: 'المحفظة', use: 'لعرض الشركات والقطاعات', name_en: 'Portfolio', use_en: 'For presenting companies and sectors',
      bg: '#24375A', ink: '#FFFFFF', text: '#D9DFEA', muted: '#9AA6BC', accent: '#E0566C', rule: '#3A4F78', surface: '#2C4169',
      serif: false, stat: 'topline', statValue: '#FFFFFF', column: 'card', marker: 'square',
      cover: c => {
        const { d } = c;
        const stack = coverStack(c, { x: 6.1, w: W - M - 6.1, kickerY: 1.2, titleY: 1.7, titleH: 2.4, max: 46 }, { kicker: d.accent });
        return [
          { t: 'rect', x: 0.9, y: 1.3, w: 2.7, h: 2.7, line: '#FFFFFF', lw: 1.5 },
          { t: 'rect', x: 2.05, y: 2.45, w: 2.7, h: 2.7, fill: d.accent },
          { t: 'rect', x: 3.2, y: 3.6, w: 2.1, h: 2.1, line: d.muted, lw: 1 },
          { t: 'line', x1: 0, y1: 6.55, x2: W, y2: 6.55, color: d.rule, lw: 0.75 },
          ...stack.els,
          ...statsRow(c, { x: 6.1, y: Math.max(stack.end + 0.5, 5.0), w: W - M - 6.1, h: 1.4 }),
        ];
      },
      page: c => ({
        els: [
          { t: 'rect', x: W - M - 0.26, y: 0.42, w: 0.26, h: 0.26, fill: c.d.accent },
          { t: 'rect', x: W - M - 0.44, y: 0.6, w: 0.26, h: 0.26, line: '#FFFFFF', lw: 1 },
          ...runningFoot(c, 6.95, c.d.muted),
        ],
        body: { x: M, y: 0.75, w: W - 2 * M - 0.7, h: 5.9 },
      }),
    },
  ];
}

/** Designs offered before 9 December 2026, kept so a saved choice still opens a close match. */
const RENAMED: Record<string, string> = { night: 'navy', creek: 'wayfinding', oasis: 'moss', pearl: 'magazine' };

export const slideDesign = (id: string | null | undefined): SlideDesign =>
  SLIDE_DESIGNS.find(d => d.id === (id && RENAMED[id] ? RENAMED[id] : id)) ?? SLIDE_DESIGNS[0];
