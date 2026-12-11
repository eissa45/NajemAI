'use client';

import { useEffect, useState } from 'react';
import { Loader2, RefreshCw } from 'lucide-react';
import { NeuroCard } from '@/components/neuromorphic/NeuroPrimitives';
import { findAgent } from '@/lib/agents/catalog';
import { COMPANY_SHORT, COMPANY_SHORT_EN } from '@/lib/agents/companyStyle';
import { useLocale, useT } from '@/lib/useT';
import { cn } from '@/lib/utils';
import { CHAT_MODE_AR, DEPTH_AR, type ChatMode, type Depth } from '@/types/chat';
import { PROVIDER_AR, PROVIDER_EN, type Performance } from '@/types/performance';

const WINDOWS = [7, 30, 90] as const;

const SERIES = [
  { key: 'chats', label: 'محادثات', label_en: 'Chats', color: '#C8A56A' },
  { key: 'workflows', label: 'أتمتات', label_en: 'Automations', color: '#B49AF0' },
  { key: 'invoices', label: 'فواتير', label_en: 'Invoices', color: '#F29CC4' },
] as const;

const CHAT_MODE_EN: Record<ChatMode, string> = { chat: 'Najem Bot', slides: 'Slides', documents: 'Documents', search: 'Search' };
const DEPTH_EN: Record<Depth, string> = { low: 'Light', medium: 'Medium', high: 'Deep', max: 'Deepest' };

const aed = (value: string | number) => Number(value).toLocaleString('en-US', { maximumFractionDigits: 0 });

export function PerformanceDashboard() {
  const t = useT();
  const english = useLocale() === 'en';
  const seriesLabel = (s: (typeof SERIES)[number]) => (english ? s.label_en : s.label);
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
      if (!response.ok) throw new Error(typeof body?.error === 'string' ? body.error : t('تعذر تحميل الأرقام.', 'Could not load the figures.'));
      setData(body);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : t('تعذر تحميل الأرقام.', 'Could not load the figures.'));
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
          <h1 className="text-3xl font-semibold leading-snug">{t('لوحة الأداء', 'Performance')}</h1>
          <p className="mt-2 text-base leading-8 text-mist">{t('ماذا أنجز نجم خلال الفترة: المحادثات والأتمتات والفواتير.', 'What Najem did in the period: chats, automations and invoices.')}</p>
        </div>
        <div className="flex items-center gap-2">
          <div role="radiogroup" aria-label={t('الفترة', 'Period')} className="flex gap-1 rounded-[12px] p-1 shadow-well">
            {WINDOWS.map(w => (
              <button key={w} type="button" role="radio" aria-checked={days === w} onClick={() => setDays(w)} className={cn('rounded-[9px] px-3 py-1.5 text-sm', days === w ? 'bg-accent/15 text-accent' : 'text-mist hover:text-ink')}>
                {t(`${w} يوماً`, `${w} days`)}
              </button>
            ))}
          </div>
          <button type="button" onClick={() => void load()} className="flex h-9 w-9 items-center justify-center rounded-[10px] text-mist shadow-raised-sm hover:text-ink">
            {loading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <RefreshCw className="h-4 w-4" aria-hidden />}
            <span className="sr-only">{t('تحديث', 'Refresh')}</span>
          </button>
        </div>
      </header>

      {error && <p role="alert" className="rounded-[14px] bg-red-500/10 px-4 py-3 text-sm text-red-300">{error}</p>}

      {data && (
        <>
          <section aria-label={t('الأرقام الرئيسية', 'Key figures')} className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Kpi
              label={t('محادثات نجم بوت', 'Najem Bot chats')}
              value={data.chat.count}
              note={
                data.chat.count
                  ? t(`${Math.round((data.chat.answered_by_model / data.chat.count) * 100)}% أجاب عنها نموذج`, `${Math.round((data.chat.answered_by_model / data.chat.count) * 100)}% answered by a model`)
                  : t('لا محادثات بعد', 'No chats yet')
              }
            />
            <Kpi
              label={t('متوسط زمن الإجابة', 'Average answer time')}
              value={data.chat.count ? t(`${(data.chat.avg_latency_ms / 1000).toFixed(1)} ث`, `${(data.chat.avg_latency_ms / 1000).toFixed(1)} s`) : '—'}
              note={t(`${data.chat.masked} رسالة أُخفيت فيها بيانات شخصية`, `${data.chat.masked} ${data.chat.masked === 1 ? 'message' : 'messages'} with personal data masked`)}
            />
            <Kpi
              label={t('أتمتات صُممت', 'Automations designed')}
              value={data.workflows.count}
              note={t(`${data.workflows.legal} منها قانونية مع ذاكرة المنشأة`, `${data.workflows.legal} legal, with organisation memory`)}
            />
            <Kpi
              label={t('فواتير مرحّلة', 'Invoices posted')}
              value={data.invoices.posted}
              note={t(`${aed(data.invoices.posted_total)} درهم · ${data.invoices.pending} بانتظار القرار`, `AED ${aed(data.invoices.posted_total)} · ${data.invoices.pending} awaiting a decision`)}
            />
          </section>

          <NeuroCard className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-base font-semibold">{t('النشاط اليومي', 'Daily activity')}</h2>
              <ul className="flex flex-wrap gap-4 text-xs text-mist">
                {SERIES.map(s => (
                  <li key={s.key} className="flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-sm" style={{ background: s.color }} aria-hidden />
                    {seriesLabel(s)}
                  </li>
                ))}
              </ul>
            </div>
            <DailyChart series={data.series} />
          </NeuroCard>

          <div className="grid gap-4 lg:grid-cols-3">
            <Breakdown
              title={t('من أجاب', 'Answered by')}
              rows={Object.entries(data.chat.by_provider).map(([k, v]) => [(english ? PROVIDER_EN : PROVIDER_AR)[k] ?? k, v])}
            />
            <Breakdown
              title={t('درجة البحث', 'Search depth')}
              rows={(['low', 'medium', 'high', 'max'] as Depth[]).map(d => [english ? DEPTH_EN[d] : DEPTH_AR[d], data.chat.by_depth[d] ?? 0])}
            />
            <Breakdown
              title={t('نوع العمل', 'Type of work')}
              rows={(['chat', 'slides', 'documents', 'search'] as ChatMode[]).map(m => [english ? CHAT_MODE_EN[m] : CHAT_MODE_AR[m], data.chat.by_mode[m] ?? 0])}
            />
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <NeuroCard className="flex flex-col gap-3">
              <h2 className="text-base font-semibold">{t('الوكلاء الأكثر عملاً', 'Busiest agents')}</h2>
              {data.top_agents.length === 0 ? (
                <p className="text-sm text-mist">{t('لم يعمل أي وكيل خلال الفترة.', 'No agent worked in this period.')}</p>
              ) : (
                <ol className="flex flex-col gap-2">
                  {data.top_agents.map(a => (
                    <li key={a.id} className="flex items-baseline gap-3 text-sm">
                      <span className="min-w-0 flex-1 truncate">{english ? findAgent(a.id)?.name_en ?? a.name : a.name}</span>
                      <span className="shrink-0 text-xs text-mist">
                        {a.company ? (english ? (COMPANY_SHORT_EN as Record<string, string>) : (COMPANY_SHORT as Record<string, string>))[a.company] ?? a.company : ''}
                      </span>
                      <span className="w-10 shrink-0 text-end tabular-nums">{a.count}</span>
                    </li>
                  ))}
                </ol>
              )}
            </NeuroCard>
            <NeuroCard className="flex flex-col gap-3">
              <h2 className="text-base font-semibold">{t('الفواتير', 'Invoices')}</h2>
              <dl className="grid grid-cols-2 gap-3 text-sm">
                <Stat label={t('مرحّلة', 'Posted')} value={data.invoices.posted} />
                <Stat label={t('بانتظار القرار', 'Awaiting a decision')} value={data.invoices.pending} />
                <Stat label={t('مرفوضة', 'Rejected')} value={data.invoices.rejected} />
                <Stat label={t('رُفعت للاعتماد عبر واتساب', 'Sent for approval on WhatsApp')} value={data.invoices.escalated} />
              </dl>
            </NeuroCard>
          </div>
        </>
      )}

      {!data && loading && (
        <p className="flex items-center gap-2 text-sm text-mist">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
          {t('جارٍ التحميل…', 'Loading…')}
        </p>
      )}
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
  const t = useT();
  const total = rows.reduce((sum, [, v]) => sum + v, 0);
  return (
    <NeuroCard className="flex flex-col gap-3">
      <h2 className="text-base font-semibold">{title}</h2>
      {total === 0 ? (
        <p className="text-sm text-mist">{t('لا بيانات بعد.', 'No data yet.')}</p>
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
  const t = useT();
  const english = useLocale() === 'en';
  const max = Math.max(1, ...series.map(d => d.chats + d.workflows + d.invoices));
  const width = 720;
  const height = 180;
  const gap = series.length > 40 ? 1 : 3;
  const bar = (width - gap * (series.length - 1)) / series.length;
  const label = (day: string) => day.slice(5).replace('-', '/');

  return (
    <>
      <svg viewBox={`0 0 ${width} ${height + 20}`} className="h-auto w-full" role="img" aria-label={t('النشاط اليومي', 'Daily activity')} direction="ltr">
        <line x1={0} x2={width} y1={height} y2={height} className="stroke-tint/10" />
        {series.map((d, i) => {
          let y = height;
          const x = i * (bar + gap);
          return (
            <g key={d.day}>
              <title>{t(`${d.day}: ${d.chats} محادثة، ${d.workflows} أتمتة، ${d.invoices} فاتورة`, `${d.day}: ${d.chats} chats, ${d.workflows} automations, ${d.invoices} invoices`)}</title>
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
        <caption>{t('النشاط اليومي', 'Daily activity')}</caption>
        <thead><tr><th>{t('اليوم', 'Day')}</th>{SERIES.map(s => <th key={s.key}>{english ? s.label_en : s.label}</th>)}</tr></thead>
        <tbody>
          {series.map(d => <tr key={d.day}><td>{d.day}</td>{SERIES.map(s => <td key={s.key}>{d[s.key]}</td>)}</tr>)}
        </tbody>
      </table>
    </>
  );
}
