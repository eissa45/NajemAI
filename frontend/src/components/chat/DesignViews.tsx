import type { CSSProperties, ReactNode } from 'react';
import type { Block, Run } from '@/lib/chat/blocks';
import type { Slide } from '@/lib/chat/slides';
import { H, W, scene, type El } from '@/lib/chat/slideScene';
import type { DocTheme, SlideTheme } from '@/lib/chat/themes';

/*
 * The on-screen and printed form of a deck slide and a document page. Styles are inline so the
 * same markup prints in a bare frame. A slide is drawn from its scene (lib/chat/slideScene),
 * the same one the PowerPoint file is built from: shapes in an SVG measured in inches, text in
 * boxes placed in % of the canvas, type in cqw where 1pt = 0.1042cqw.
 */

const pt = (size: number) => `${(size / 9.6).toFixed(3)}cqw`;
const SERIF = '"Noto Naskh Arabic", "Amiri", "Times New Roman", serif';
const place = (x: number, y: number, w: number, h: number): CSSProperties => ({
  position: 'absolute',
  left: `${(x / W) * 100}%`,
  top: `${(y / H) * 100}%`,
  width: `${(w / W) * 100}%`,
  height: `${(h / H) * 100}%`,
});
const MARK = { dot: '●', square: '■', dash: '–' } as const;

function ShapeView({ el }: { el: El }) {
  const stroke = (color?: string, lw?: number) => (color ? { stroke: color, strokeWidth: (lw ?? 1) / 72 } : { stroke: 'none' });
  switch (el.t) {
    case 'rect':
      return <rect x={el.x} y={el.y} width={el.w} height={el.h} fill={el.fill ?? 'none'} fillOpacity={el.alpha} {...stroke(el.line, el.lw)} />;
    case 'image':
      return <image href={el.src} x={el.x} y={el.y} width={el.w} height={el.h} preserveAspectRatio="xMidYMid slice" />;
    case 'fade': {
      // Same settings, same gradient, so a shared id across slides is harmless.
      const id = `fade-${el.color.slice(1)}-${el.from}-${el.to}-${el.dir}`.replace(/./g, '_');
      return (
        <g>
          <defs>
            <linearGradient id={id} x1="0" y1="0" x2={el.dir === 'x' ? 1 : 0} y2={el.dir === 'y' ? 1 : 0}>
              <stop offset="0" stopColor={el.color} stopOpacity={el.from} />
              <stop offset="1" stopColor={el.color} stopOpacity={el.to} />
            </linearGradient>
          </defs>
          <rect x={el.x} y={el.y} width={el.w} height={el.h} fill={`url(#${id})`} />
        </g>
      );
    }
    case 'ellipse':
      return <ellipse cx={el.x + el.w / 2} cy={el.y + el.h / 2} rx={el.w / 2} ry={el.h / 2} fill={el.fill ?? 'none'} {...stroke(el.line, el.lw)} />;
    case 'line':
      return <line x1={el.x1} y1={el.y1} x2={el.x2} y2={el.y2} {...stroke(el.color, el.lw)} />;
    case 'poly': {
      // Rounded so the server and the browser print the same numbers (Math.sin differs in the last digit).
      const points = el.pts.map(p => p.map(n => Math.round(n * 1000) / 1000).join(',')).join(' ');
      return el.open
        ? <polyline points={points} fill="none" strokeLinejoin="round" strokeLinecap="round" {...stroke(el.line, el.lw)} />
        : <polygon points={points} fill={el.fill ?? 'none'} strokeLinejoin="round" {...stroke(el.line, el.lw)} />;
    }
    default:
      return null;
  }
}

function TextView({ el }: { el: El }) {
  if (el.t === 'text') {
    const justify = el.valign === 'bottom' ? 'flex-end' : el.valign === 'middle' ? 'center' : 'flex-start';
    return (
      <div
        style={{
          ...place(el.x, el.y, el.w, el.h),
          display: 'flex', flexDirection: 'column', justifyContent: justify, overflow: 'hidden',
          padding: el.pad ? `0 ${((el.pad / W) * 100).toFixed(3)}cqw` : 0,
          background: el.fill, color: el.color, fontSize: pt(el.size), lineHeight: el.lh ?? 1.3,
          fontWeight: el.bold ? 700 : 400, fontFamily: el.serif ? SERIF : 'inherit',
          textAlign: el.align === 'left' ? 'left' : el.align === 'center' ? 'center' : 'right',
          whiteSpace: 'pre-line', letterSpacing: 0,
        }}
      >
        <span dir={el.align === 'left' ? 'ltr' : 'rtl'}>{el.text}</span>
      </div>
    );
  }
  if (el.t === 'list') {
    return (
      <ul style={{ ...place(el.x, el.y, el.w, el.h), margin: 0, padding: 0, listStyle: 'none', overflow: 'hidden', color: el.color, fontSize: pt(el.size), lineHeight: el.lh ?? 1.5 }}>
        {el.items.map((item, i) => (
          <li key={i} style={{ display: 'flex', gap: '0.6em', marginBottom: pt(el.gap ?? 8) }}>
            <span aria-hidden style={{ color: el.markerColor, flexShrink: 0, fontSize: el.marker === 'dash' ? '1em' : '0.62em', lineHeight: el.marker === 'dash' ? undefined : 2.4 }}>{MARK[el.marker]}</span>
            <span>{item}</span>
          </li>
        ))}
      </ul>
    );
  }
  return null;
}

/** One slide of a deck, drawn from its scene. */
export function SlideView({ theme, slides, index }: { theme: SlideTheme; slides: Slide[]; index: number }) {
  const els = scene(theme, slides, index);
  return (
    <div style={{ containerType: 'inline-size', width: '100%' }}>
      <div dir="rtl" style={{ position: 'relative', aspectRatio: `${W} / ${H}`, overflow: 'hidden', background: theme.bg, fontFamily: 'inherit' }}>
        <svg aria-hidden viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }}>
          {els.map((el, i) => <ShapeView key={i} el={el} />)}
        </svg>
        {els.map((el, i) => <TextView key={i} el={el} />)}
      </div>
    </div>
  );
}

function RunsView({ value }: { value: Run[] }) {
  return <>{value.map((r, i) => (r.bold ? <strong key={i}>{r.text}</strong> : <span key={i}>{r.text}</span>))}</>;
}

/** A document set on its page, in the chosen design. */
export function DocPage({ theme, blocks, print = false }: { theme: DocTheme; blocks: Block[]; print?: boolean }) {
  const { banded } = theme;
  const titleRule = { double: `4px double ${theme.accent}`, thin: `1px solid ${theme.muted}`, thick: `5px solid ${theme.accent}`, none: 'none' }[theme.titleRule];
  const pad = print ? '0' : 'clamp(1.25rem, 5%, 2.75rem)';
  const out: ReactNode[] = [];
  let titled = false;

  blocks.forEach((b, i) => {
    if (b.kind === 'title') {
      titled = true;
      const { image } = theme;
      if (image) {
        // The photograph runs edge to edge above the title and fades into the band or the paper.
        out.push(
          <div
            key={`image-${i}`}
            aria-hidden
            data-img={image}
            style={{
              margin: print ? '0' : `calc(-1 * ${pad}) calc(-1 * ${pad}) 0`,
              aspectRatio: '3 / 1',
              background: `linear-gradient(to bottom, transparent 55%, ${banded ? theme.band : theme.paper}), url(${image}) center / cover`,
            }}
          />,
        );
      }
      out.push(
        <header
          key={i}
          style={{
            margin: banded ? `${print ? '0 0 1.4em' : `${image ? '0' : `calc(-1 * ${pad})`} calc(-1 * ${pad}) 1.4em`}` : image ? '0.6em 0 1.4em' : '0 0 1.4em',
            padding: banded ? `1.6em ${print ? '1.2em' : pad} 1.4em` : '0 0 0.7em',
            background: banded ? theme.band : 'transparent',
            color: banded ? theme.onBand : theme.title,
            borderBottom: titleRule,
            textAlign: theme.titleAlign,
          }}
        >
          <h1 style={{ margin: 0, fontSize: theme.compact ? '1.55em' : '1.85em', fontWeight: 700, lineHeight: 1.35, letterSpacing: 0 }}>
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
            paddingInlineStart: big && (theme.headingStyle === 'bar' || theme.headingStyle === 'tint') ? '0.6em' : 0,
            borderInlineStart: big && theme.headingStyle === 'bar' ? `4px solid ${theme.accent}` : 'none',
            borderBottom: big && theme.headingStyle === 'underline' ? `1px solid ${theme.accent}55` : 'none',
            paddingBottom: big && theme.headingStyle === 'underline' ? '0.25em' : 0,
            background: big && theme.headingStyle === 'tint' ? theme.surface : 'transparent',
            paddingBlock: big && theme.headingStyle === 'tint' ? '0.3em' : undefined,
            borderRadius: big && theme.headingStyle === 'tint' ? 6 : 0,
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
    } else if (b.kind === 'table') {
      const cell = { padding: '0.45em 0.7em', textAlign: 'start' as const, verticalAlign: 'top' as const, border: `1px solid ${theme.muted}40` };
      out.push(
        <table key={i} style={{ width: '100%', borderCollapse: 'collapse', margin: '0.3em 0 1em', lineHeight: 1.7, fontSize: '0.95em', breakInside: 'avoid' }}>
          {b.header.length > 0 && (
            <thead>
              <tr style={{ background: theme.surface }}>
                {b.header.map((h, j) => <th key={j} style={{ ...cell, fontWeight: 700, color: theme.heading }}><RunsView value={h} /></th>)}
              </tr>
            </thead>
          )}
          <tbody>
            {b.rows.map((row, r) => (
              <tr key={r}>{row.map((c, j) => <td key={j} style={cell}><RunsView value={c} /></td>)}</tr>
            ))}
          </tbody>
        </table>,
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
        fontFamily: theme.serif ? '"Noto Naskh Arabic", "Amiri", "Times New Roman", serif' : undefined,
        borderRadius: print ? 0 : 14,
        overflow: 'hidden',
        boxShadow: print ? 'none' : '0 18px 40px -24px rgb(0 0 0 / 0.6)',
      }}
    >
      {!titled && theme.strip && <div aria-hidden style={{ height: 6, background: banded ? theme.band : theme.accent, margin: print ? '0 0 1.2em' : `calc(-1 * ${pad}) calc(-1 * ${pad}) 1.4em` }} />}
      {out}
    </div>
  );
}
