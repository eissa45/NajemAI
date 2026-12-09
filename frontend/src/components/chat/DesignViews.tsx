import type { CSSProperties, ReactNode } from 'react';
import type { Block, Run } from '@/lib/chat/blocks';
import type { Slide } from '@/lib/chat/slides';
import type { DocTheme, SlideTheme } from '@/lib/chat/themes';

/*
 * The on-screen and printed form of a deck slide and a document page. Styles are inline so the
 * same markup prints in a bare frame. Slide geometry follows the PowerPoint file (13.333 × 7.5
 * inches): x in % of 13.333, y in % of 7.5, type in cqw where 1pt = 0.1042cqw.
 */

const W = 13.333;
const H = 7.5;
const pt = (size: number) => `${(size / 9.6).toFixed(3)}cqw`;
const box = (x: number, y: number, w: number, h: number): CSSProperties => ({
  position: 'absolute',
  left: `${((W - x - w) / W) * 100}%`,
  top: `${(y / H) * 100}%`,
  width: `${(w / W) * 100}%`,
  height: `${(h / H) * 100}%`,
});
/** Shapes, also placed from the left. */
const shape = (x: number, y: number, w: number, h: number, style: CSSProperties = {}): CSSProperties => ({
  position: 'absolute',
  left: `${(x / W) * 100}%`,
  top: `${(y / H) * 100}%`,
  width: `${(w / W) * 100}%`,
  height: `${(h / H) * 100}%`,
  ...style,
});

/** Where each layout puts its text: [distance from the right edge, top, width, height] in inches. Shared with the PowerPoint export. */
export function slideFrame(theme: SlideTheme, cover: boolean) {
  const l = theme.id;
  if (cover) {
    if (l === 'night') return { title: [0.9, 2.3, 10.5, 1.6], body: [0.9, 4.25, 10.5, 1.6], titleColor: theme.title, bodyColor: theme.muted, size: 46 };
    if (l === 'creek') return { title: [0.9, 2.2, 11.5, 1.6], body: [0.9, 4.15, 11.5, 1.6], titleColor: theme.onBand, bodyColor: '#BFD4E6', size: 46 };
    if (l === 'oasis') return { title: [0.6, 2.2, 5.4, 2.0], body: [0.6, 4.4, 5.4, 1.6], titleColor: theme.onBand, bodyColor: '#CFE0D4', size: 40 };
    return { title: [0.9, 2.3, 7.8, 1.6], body: [0.9, 4.2, 7.8, 1.6], titleColor: theme.title, bodyColor: theme.muted, size: 46 };
  }
  if (l === 'creek') return { title: [0.7, 0.28, 11.9, 0.95], body: [0.7, 1.95, 11.9, 4.9], titleColor: theme.onBand, bodyColor: theme.text, size: 32 };
  if (l === 'oasis') return { title: [1.0, 0.55, 11.4, 1.0], body: [1.0, 1.95, 11.4, 4.9], titleColor: theme.title, bodyColor: theme.text, size: 32 };
  if (l === 'pearl') return { title: [0.7, 0.6, 10.2, 1.0], body: [0.7, 2.0, 10.2, 4.8], titleColor: theme.title, bodyColor: theme.text, size: 32 };
  return { title: [0.9, 0.55, 11.4, 1.0], body: [0.9, 1.95, 11.4, 4.9], titleColor: theme.title, bodyColor: theme.text, size: 32 };
}

/** Coloured shapes behind the text, in inches from the top-left corner. */
export function slideShapes(theme: SlideTheme, cover: boolean): { x: number; y: number; w: number; h: number; color: string; round?: boolean }[] {
  const l = theme.id;
  if (l === 'night') {
    return cover
      ? [
          { x: -2.2, y: 3.6, w: 6.4, h: 6.4, color: theme.band, round: true },
          { x: W - 0.9 - 2.6, y: 4.0, w: 2.6, h: 0.07, color: theme.accent },
        ]
      : [{ x: W - 0.62, y: 0.62, w: 0.09, h: 0.86, color: theme.accent }];
  }
  if (l === 'creek') {
    return cover
      ? [
          { x: 0, y: 0, w: W, h: H, color: theme.band },
          { x: W - 0.9 - 2.6, y: 3.95, w: 2.6, h: 0.07, color: theme.accent },
        ]
      : [
          { x: 0, y: 0, w: W, h: 1.5, color: theme.band },
          { x: 0, y: 1.5, w: W, h: 0.07, color: theme.accent },
        ];
  }
  if (l === 'oasis') {
    return cover
      ? [
          { x: W - 6.6, y: 0, w: 6.6, h: H, color: theme.band },
          { x: W - 0.6 - 1.6, y: 4.25, w: 1.6, h: 0.07, color: theme.accent },
          { x: 0.9, y: 2.3, w: 2.8, h: 2.8, color: '#E4EBDF', round: true },
        ]
      : [
          { x: W - 0.32, y: 0, w: 0.32, h: H, color: theme.band },
          { x: W - 1.0 - 0.22, y: 0.2, w: 0.22, h: 0.22, color: theme.accent },
        ];
  }
  return cover
    ? [
        { x: -1.6, y: -1.2, w: 5.6, h: 5.6, color: theme.band, round: true },
        { x: 1.4, y: 4.6, w: 1.5, h: 1.5, color: theme.accent, round: true },
        { x: W - 0.9 - 2.2, y: 4.0, w: 2.2, h: 0.07, color: theme.accent },
      ]
    : [
        { x: -1.4, y: -1.4, w: 3.6, h: 3.6, color: theme.band, round: true },
        { x: W - 0.7 - 1.4, y: 1.62, w: 1.4, h: 0.06, color: theme.accent },
      ];
}

const textOf = (s: string) => s.replace(/\*\*/g, '');

export function SlideView({ theme, slide, index, total, cover }: { theme: SlideTheme; slide: Slide; index: number; total: number; cover: boolean }) {
  const frame = slideFrame(theme, cover);
  const [tx, ty, tw, th] = frame.title;
  const [bx, by, bw, bh] = frame.body;
  const points = cover ? slide.points.slice(0, 3) : slide.points;

  return (
    <div style={{ containerType: 'inline-size', width: '100%' }}>
      <div dir="rtl" style={{ position: 'relative', aspectRatio: `${W} / ${H}`, overflow: 'hidden', background: theme.bg, fontFamily: 'inherit' }}>
        {slideShapes(theme, cover).map((s, i) => (
          <span key={i} aria-hidden style={shape(s.x, s.y, s.w, s.h, { background: s.color, borderRadius: s.round ? '50%' : 0 })} />
        ))}
        <h3 style={{ ...box(tx, ty, tw, th), margin: 0, display: 'flex', alignItems: cover ? 'flex-end' : 'center', color: frame.titleColor, fontSize: pt(frame.size), fontWeight: 700, lineHeight: 1.25, overflow: 'hidden' }}>
          <span style={{ display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{textOf(slide.title)}</span>
        </h3>
        <ul style={{ ...box(bx, by, bw, bh), margin: 0, padding: 0, listStyle: 'none', color: frame.bodyColor, fontSize: pt(cover ? 20 : 23), lineHeight: 1.5, overflow: 'hidden' }}>
          {points.map((p, i) => (
            <li key={i} style={{ display: 'flex', gap: '0.6em', marginBottom: '0.45em' }}>
              {!cover && <span aria-hidden style={{ color: theme.accent, flexShrink: 0 }}>●</span>}
              <span>{textOf(p)}</span>
            </li>
          ))}
        </ul>
        {!cover && (
          <span style={{ position: 'absolute', left: `${(0.5 / W) * 100}%`, bottom: `${(0.3 / H) * 100}%`, color: theme.muted, fontSize: pt(11) }}>
            {index + 1} / {total}
          </span>
        )}
      </div>
    </div>
  );
}

function RunsView({ value }: { value: Run[] }) {
  return <>{value.map((r, i) => (r.bold ? <strong key={i}>{r.text}</strong> : <span key={i}>{r.text}</span>))}</>;
}

/** A document set on its page, in the chosen design. */
export function DocPage({ theme, blocks, print = false }: { theme: DocTheme; blocks: Block[]; print?: boolean }) {
  const l = theme.id;
  const banded = l === 'modern' || l === 'oasis';
  const pad = print ? '0' : 'clamp(1.25rem, 5%, 2.75rem)';
  const out: ReactNode[] = [];
  let titled = false;

  blocks.forEach((b, i) => {
    if (b.kind === 'title') {
      titled = true;
      out.push(
        <header
          key={i}
          style={{
            margin: banded ? `${print ? '0 0 1.4em' : `calc(-1 * ${pad}) calc(-1 * ${pad}) 1.4em`}` : '0 0 1.4em',
            padding: banded ? `1.6em ${print ? '1.2em' : pad} 1.4em` : '0 0 0.7em',
            background: banded ? theme.band : 'transparent',
            color: banded ? theme.onBand : theme.title,
            borderBottom: l === 'formal' ? `4px double ${theme.accent}` : l === 'minimal' ? `1px solid ${theme.muted}` : l === 'oasis' ? `5px solid ${theme.accent}` : 'none',
            textAlign: l === 'formal' ? 'center' : 'start',
          }}
        >
          <h1 style={{ margin: 0, fontSize: l === 'minimal' ? '1.55em' : '1.85em', fontWeight: 700, lineHeight: 1.35, letterSpacing: 0 }}>
            <RunsView value={b.runs} />
          </h1>
        </header>,
      );
    } else if (b.kind === 'heading' || b.kind === 'subheading') {
      const big = b.kind === 'heading';
      out.push(
        <h2
          key={i}
          style={{
            margin: '1.3em 0 0.5em',
            fontSize: big ? '1.18em' : '1.04em',
            fontWeight: 700,
            color: theme.heading,
            paddingInlineStart: l === 'modern' && big ? '0.6em' : 0,
            borderInlineStart: l === 'modern' && big ? `4px solid ${theme.accent}` : 'none',
            borderBottom: l === 'oasis' && big ? `1px solid ${theme.accent}55` : 'none',
            paddingBottom: l === 'oasis' && big ? '0.25em' : 0,
          }}
        >
          <RunsView value={b.runs} />
        </h2>,
      );
    } else if (b.kind === 'paragraph') {
      out.push(<p key={i} style={{ margin: '0 0 0.7em', lineHeight: 1.9 }}><RunsView value={b.runs} /></p>);
    } else if (b.kind === 'bullets' || b.kind === 'numbers') {
      const List = b.kind === 'numbers' ? 'ol' : 'ul';
      out.push(
        <List key={i} style={{ margin: '0 0 0.8em', paddingInlineStart: '1.5em', lineHeight: 1.85, listStyleType: b.kind === 'numbers' ? 'decimal' : 'disc' }}>
          {b.items.map((item, j) => <li key={j} style={{ marginBottom: '0.2em', paddingInlineStart: '0.2em' }}><RunsView value={item} /></li>)}
        </List>,
      );
    }
  });

  return (
    <div
      dir="rtl"
      style={{
        background: theme.paper,
        color: theme.text,
        padding: pad,
        fontSize: print ? '11.5pt' : '0.92rem',
        borderRadius: print ? 0 : 14,
        overflow: 'hidden',
        boxShadow: print ? 'none' : '0 18px 40px -24px rgb(0 0 0 / 0.6)',
      }}
    >
      {!titled && l !== 'minimal' && <div aria-hidden style={{ height: 6, background: banded ? theme.band : theme.accent, margin: print ? '0 0 1.2em' : `calc(-1 * ${pad}) calc(-1 * ${pad}) 1.4em` }} />}
      {out}
    </div>
  );
}
