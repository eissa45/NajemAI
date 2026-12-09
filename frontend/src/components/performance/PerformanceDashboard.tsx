'use client';

import { useEffect, useState } from 'react';
import { Loader2, RefreshCw } from 'lucide-react';
import { NeuroCard } from '@/components/neuromorphic/NeuroPrimitives';
import { COMPANY_SHORT } from '@/lib/agents/companyStyle';
import { cn } from '@/lib/utils';
import { CHAT_MODE_AR, DEPTH_AR, type ChatMode, type Depth } from '@/types/chat';
import { PROVIDER_AR, type Performance } from '@/types/performance';

const WINDOWS = [7, 30, 90] as const;

const SERIES = [
  { key: 'chats', label: 'محادثات', color: '#C8A56A' },
  { key: 'workflows', label: 'أتمتات', color: '#B49AF0' },
  { key: 'invoices', label: 'فواتير', color: '#F29CC4' },
] as const;

const aed = (value: string | number) => Number(value).toLocaleString('en-US', { maximumFractionDigits: 0 });

export function PerformanceDashboard() {
  const [days, setDays] = useState<(typeof WINDOWS)[number]>(30);
  const [data, setData] = useState<Performance | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  async function load(window = days) {
    setLoading(true);
    setError('');
    try {
      const response = await fetch(`/api/performance?days=${window}`, { cache: 'no-store' });
      const body = await response.json().catch(() => null);
      if (!response.ok) throw new Error(typeof body?.error === 'string' ? body.error : 'تعذر تحميل الأرقام.');
      setData(body);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'تعذر تحميل الأرقام.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load(days);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [days]);

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold leading-snug">لوحة الأداء</h1>
          <p className="mt-2 text-base leading-8 text-mist">ماذا أنجز نجم خلال الفترة: المحادثات والأتمتات والفواتير.</p>
        </div>
        <div className="flex items-center gap-2">
          <div role="radiogroup" aria-label="الفترة" className="flex gap-1 rounded-[12px] p-1 shadow-well">
            {WINDOWS.map(w => (
              <button key={w} type="button" role="radio" aria-checked={days === w} onClick={() => setDays(w)} className={cn('rounded-[9px] px-3 py-1.5 text-sm', days === w ? 'bg-accent/15 text-accent' : 'text-mist hover:text-ink')}>
                {w} يوماً
              </button>
            ))}
          </div>
          <button type="button" onClick={() => void load()} className="flex h-9 w-9 items-center justify-center rounded-[10px] text-mist shadow-raised-sm hover:text-ink">
            {loading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <RefreshCw className="h-4 w-4" aria-hidden />}
            <span className="sr-only">تحديث</span>
          </button>
        </div>
      </header>

      {error && <p role="alert" className="rounded-[14px] bg-red-500/10 px-4 py-3 text-sm text-red-300">{error}</p>}

      {data && (
        <>
          <section aria-label="الأرقام الرئيسية" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Kpi label="محادثات نجم بوت" value={data.chat.count} note={data.chat.count ? `${Math.round((data.chat.answered_by_model / data.chat.count) * 100)}% أجاب عنها نموذج` : 'لا محادثات بعد'} />
            <Kpi label="متوسط زمن الإجابة" value={data.chat.count ? `${(data.chat.avg_latency_ms / 1000).toFixed(1)} ث` : '—'} note={`${data.chat.masked} رسالة أُخفيت فيها بيانات شخصية`} />
            <Kpi label="أتمتات صُممت" value={data.workflows.count} note={`${data.workflows.legal} منها قانونية بقيت محلياً`} />
            <Kpi label="فواتير مرحّلة" value={data.invoices.posted} note={`${aed(data.invoices.posted_total)} درهم · ${data.invoices.pending} بانتظار القرار`} />
          </section>

          <NeuroCard className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-base font-semibold">النشاط اليومي</h2>
              <ul className="flex flex-wrap gap-4 text-xs text-mist">
                {SERIES.map(s => (
                  <li key={s.key} className="flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-sm" style={{ background: s.color }} aria-hidden />
                    {s.label}
                  </li>
                ))}
              </ul>
            </div>
            <DailyChart series={data.series} />
          </NeuroCard>

          <div className="grid gap-4 lg:grid-cols-3">
            <Breakdown title="من أجاب" rows={Object.entries(data.chat.by_provider).map(([k, v]) => [PROVIDER_AR[k] ?? k, v])} />
            <Breakdown title="درجة البحث" rows={(['low', 'medium', 'high', 'max'] as Depth[]).map(d => [DEPTH_AR[d], data.chat.by_depth[d] ?? 0])} />
            <Breakdown title="نوع العمل" rows={(['chat', 'slides', 'documents', 'search'] as ChatMode[]).map(m => [CHAT_MODE_AR[m], data.chat.by_mode[m] ?? 0])} />
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <NeuroCard className="flex flex-col gap-3">
              <h2 className="text-base font-semibold">الوكلاء الأكثر عملاً</h2>
              {data.top_agents.length === 0 ? (
                <p className="text-sm text-mist">لم يعمل أي وكيل خلال الفترة.</p>
              ) : (
                <ol className="flex flex-col gap-2">
                  {data.top_agents.map(a => (
                    <li key={a.id} className="flex items-baseline gap-3 text-sm">
                      <span className="min-w-0 flex-1 truncate">{a.name}</span>
                      <span className="shrink-0 text-xs text-mist">{a.company ? (COMPANY_SHORT as Record<string, string>)[a.company] ?? a.company : ''}</span>
                      <span className="w-10 shrink-0 text-end tabular-nums">{a.count}</span>
                    </li>
                  ))}
                </ol>
              )}
            </NeuroCard>
            <NeuroCard className="flex flex-col gap-3">
              <h2 className="text-base font-semibold">الفواتير</h2>
              <dl className="grid grid-cols-2 gap-3 text-sm">
                <Stat label="مرحّلة" value={data.invoices.posted} />
                <Stat label="بانتظار القرار" value={data.invoices.pending} />
                <Stat label="مرفوضة" value={data.invoices.rejected} />
                <Stat label="رُفعت للاعتماد عبر واتساب" value={data.invoices.escalated} />
              </dl>
            </NeuroCard>
          </div>
        </>
      )}

      {!data && loading && <p className="flex items-center gap-2 text-sm text-mist"><Loader2 className="h-4 w-4 animate-spin" aria-hidden />جارٍ التحميل…</p>}
    </div>
  );
}

function Kpi({ label, value, note }: { label: string; value: number | string; note: string }) {
  return (
    <NeuroCard className="flex flex-col gap-1">
      <p className="text-sm text-mist">{label}</p>
      <p className="text-3xl font-semibold tabular-nums">{typeof value === 'number' ? value.toLocaleString('en-US') : value}</p>
      <p className="truncate text-xs text-mist" title={note}>{note}</p>
    </NeuroCard>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex flex-col gap-0.5 rounded-[12px] bg-tint/[0.03] px-3 py-2">
      <dt className="text-xs text-mist">{label}</dt>
      <dd className="text-xl font-semibold tabular-nums">{value.toLocaleString('en-US')}</dd>
    </div>
  );
}

function Breakdown({ title, rows }: { title: string; rows: [string, number][] }) {
  const total = rows.reduce((sum, [, v]) => sum + v, 0);
  return (
    <NeuroCard className="flex flex-col gap-3">
      <h2 className="text-base font-semibold">{title}</h2>
      {total === 0 ? (
        <p className="text-sm text-mist">لا بيانات بعد.</p>
      ) : (
        <ul className="flex flex-col gap-2.5">
          {rows.map(([label, value]) => (
            <li key={label} className="flex flex-col gap-1 text-sm">
              <div className="flex items-baseline gap-2">
                <span className="min-w-0 flex-1 truncate">{label}</span>
                <span className="shrink-0 tabular-nums text-mist">{value}</span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-tint/[0.05]">
                <div className="h-full rounded-full bg-accent" style={{ width: `${(value / total) * 100}%` }} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </NeuroCard>
  );
}

/** Stacked daily bars. A visually hidden table carries the same numbers for screen readers. */
function DailyChart({ series }: { series: Performance['series'] }) {
  const max = Math.max(1, ...series.map(d => d.chats + d.workflows + d.invoices));
  const width = 720;
  const height = 180;
  const gap = series.length > 40 ? 1 : 3;
  const bar = (width - gap * (series.length - 1)) / series.length;
  const label = (day: string) => day.slice(5).replace('-', '/');

  return (
    <>
      <svg viewBox={`0 0 ${width} ${height + 20}`} className="h-auto w-full" role="img" aria-label="النشاط اليومي" direction="ltr">
        <line x1={0} x2={width} y1={height} y2={height} className="stroke-tint/10" />
        {series.map((d, i) => {
          let y = height;
          const x = i * (bar + gap);
          return (
            <g key={d.day}>
              <title>{`${d.day}: ${d.chats} محادثة، ${d.workflows} أتمتة، ${d.invoices} فاتورة`}</title>
              {SERIES.map(s => {
                const h = (d[s.key] / max) * (height - 8);
                y -= h;
                return h > 0 ? <rect key={s.key} x={x} y={y} width={bar} height={h} fill={s.color} rx={Math.min(2, bar / 3)} /> : null;
              })}
              <rect x={x} y={0} width={bar} height={height} fill="transparent" />
            </g>
          );
        })}
        <text x={0} y={height + 15} className="fill-mist" fontSize={11}>{label(series[0]?.day ?? '')}</text>
        <text x={width} y={height + 15} className="fill-mist" fontSize={11} textAnchor="end">{label(series[series.length - 1]?.day ?? '')}</text>
        <text x={width} y={10} className="fill-mist" fontSize={11} textAnchor="end">{max}</text>
      </svg>
      <table className="sr-only">
        <caption>النشاط اليومي</caption>
        <thead><tr><th>اليوم</th>{SERIES.map(s => <th key={s.key}>{s.label}</th>)}</tr></thead>
        <tbody>
          {series.map(d => <tr key={d.day}><td>{d.day}</td>{SERIES.map(s => <td key={s.key}>{d[s.key]}</td>)}</tr>)}
        </tbody>
      </table>
    </>
  );
}
