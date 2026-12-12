'use client';

import type { ReactNode } from 'react';
import { useLocale } from '@/lib/useT';
import { cn } from '@/lib/utils';

export type T = (ar: string, en: string) => string;

export function useWsT(): { t: T; en: boolean } {
  const en = useLocale() === 'en';
  return { en, t: (ar, e) => (en ? e : ar) };
}

export function PageHead({ title, lead, actions }: { title: string; lead?: string; actions?: ReactNode }) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <h1 className="text-2xl font-semibold">{title}</h1>
        {lead && <p className="mt-1 max-w-2xl text-sm leading-7 text-mist">{lead}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </header>
  );
}

export function Field({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <label className={cn('flex min-w-0 flex-col gap-1 text-sm', className)}>
      <span className="text-mist">{label}</span>
      {children}
    </label>
  );
}

export function Note({ note }: { note: { ok: boolean; text: string } | null }) {
  if (!note) return null;
  return <p role={note.ok ? 'status' : 'alert'} className={cn('text-sm', note.ok ? 'text-emerald-300' : 'text-red-300')}>{note.text}</p>;
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="rounded-[14px] px-4 py-6 text-center text-sm leading-7 text-mist shadow-well">{children}</p>;
}

export const selectClass = 'min-h-10 rounded-[14px] bg-glass px-3 text-sm text-ink shadow-well focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent';

type Node = { type?: string; text?: string; attrs?: Record<string, unknown>; marks?: { type: string; attrs?: Record<string, unknown> }[]; content?: Node[] };

const safeHref = (href: unknown) => (typeof href === 'string' && (/^https:\/\//.test(href) || /^\/[a-z0-9/_-]*$/i.test(href)) ? href : null);

function Inline({ nodes }: { nodes?: Node[] }) {
  return (
    <>
      {(nodes ?? []).map((n, i) => {
        if (n.type === 'hardBreak') return <br key={i} />;
        let el: ReactNode = n.text ?? '';
        for (const m of n.marks ?? []) {
          if (m.type === 'bold') el = <strong>{el}</strong>;
          else if (m.type === 'italic') el = <em>{el}</em>;
          else if (m.type === 'code') el = <code className="rounded bg-tint/10 px-1">{el}</code>;
          else if (m.type === 'highlight') el = <mark className="bg-gold/30 text-ink">{el}</mark>;
          else if (m.type === 'link' && safeHref(m.attrs?.href)) el = <a className="text-accent underline" href={safeHref(m.attrs?.href)!} rel="noopener noreferrer">{el}</a>;
        }
        return <span key={i}>{el}</span>;
      })}
    </>
  );
}

/** Stored document content as React elements: no HTML is injected, so content can never run script. */
export function DocBody({ doc }: { doc: Node | null | undefined }) {
  const block = (b: Node, i: number): ReactNode => {
    switch (b.type) {
      case 'heading': {
        const level = Number(b.attrs?.level ?? 1);
        const cls = level === 1 ? 'text-xl font-semibold' : level === 2 ? 'text-lg font-semibold' : 'font-semibold';
        return <p key={i} role="heading" aria-level={level + 1} className={cn(cls, 'mt-3')}><Inline nodes={b.content} /></p>;
      }
      case 'bulletList': return <ul key={i} className="list-disc ps-6">{b.content?.map((li, j) => <li key={j}><Inline nodes={li.content?.[0]?.content} /></li>)}</ul>;
      case 'orderedList': return <ol key={i} className="list-decimal ps-6">{b.content?.map((li, j) => <li key={j}><Inline nodes={li.content?.[0]?.content} /></li>)}</ol>;
      case 'taskList': return (
        <ul key={i} className="flex flex-col gap-1">
          {b.content?.map((li, j) => <li key={j} className="flex items-start gap-2"><input type="checkbox" disabled checked={!!li.attrs?.checked} className="mt-1.5" aria-label="" /><span><Inline nodes={li.content?.[0]?.content} /></span></li>)}
        </ul>
      );
      case 'blockquote': return <blockquote key={i} className="border-s-2 border-accent/50 ps-3 text-mist">{b.content?.map((p, j) => <p key={j}><Inline nodes={p.content} /></p>)}</blockquote>;
      case 'codeBlock': return <pre key={i} dir="ltr" className="relative overflow-x-auto rounded-[12px] bg-tint/5 p-3 text-xs"><Inline nodes={b.content} /></pre>;
      case 'horizontalRule': return <hr key={i} className="border-tint/15" />;
      case 'table': return (
        <div key={i} className="relative overflow-x-auto">
          <table className="w-full border-collapse text-sm">
            <tbody>
              {b.content?.map((row, r) => (
                <tr key={r} className="border-b border-tint/10">
                  {row.content?.map((cell, c) => cell.type === 'tableHeader'
                    ? <th key={c} className="px-2 py-1.5 text-start font-semibold"><Inline nodes={cell.content?.[0]?.content} /></th>
                    : <td key={c} className="px-2 py-1.5"><Inline nodes={cell.content?.[0]?.content} /></td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      default: return <p key={i}><Inline nodes={b.content} /></p>;
    }
  };
  return <div className="flex flex-col gap-2 leading-8">{(doc?.content ?? []).map(block)}</div>;
}
