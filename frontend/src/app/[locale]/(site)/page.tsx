import type { Metadata } from 'next';
import Link from 'next/link';
import { MessageCircle, ShieldCheck } from 'lucide-react';
import { Constellation } from '@/components/landing/Constellation';
import { WhatIsTabs } from '@/components/landing/WhatIsTabs';
import { AGENTS_CATALOG, COMPANIES, NAJEM_CATALOG, agentsByCompany } from '@/lib/agents/catalog';
import { COMPANY_DOT, COMPANY_TEXT as COMPANY_COLOR } from '@/lib/agents/companyStyle';
import { buildDag, selectAgents } from '@/lib/agents/semanticRouter';
import { calculateInvoice, formatAed } from '@/lib/invoices/invoiceMath';
import { maskSensitive } from '@/lib/privacy/mask';
import { cn } from '@/lib/utils';
import { Pulse } from '@/components/ui/Pulse';

export const metadata: Metadata = { title: { absolute: `نجم للذكاء الاصطناعي — ${AGENTS_CATALOG.length} وكيلاً لشركتك` } };

// Everything shown below is produced by the same code the app runs.
const LEGAL_PROMPT = 'أريد تدقيق عقد توريد تجاري وتجهيز صحيفة دعوى للمحكمة';
const FINANCE_PROMPT = 'تدقيق فواتير الموردين وحساب ضريبة القيمة المضافة وترحيلها إلى دفتر الأستاذ';
const DAG = buildDag(LEGAL_PROMPT, NAJEM_CATALOG);
const FINANCE_AGENTS = selectAgents(FINANCE_PROMPT, NAJEM_CATALOG);
const INVOICE_LINES = [
  { description: 'حديد تسليح', quantity: 10, unit_price: 3000, taxable: true },
  { description: 'مسح موقع', quantity: 1, unit_price: 12857.14, taxable: true },
  { description: 'استئجار رافعة', quantity: 1, unit_price: 9523.81, taxable: true },
];
const BELOW = calculateInvoice(INVOICE_LINES.slice(0, 2));
const ABOVE = calculateInvoice(INVOICE_LINES);
const RAW_PAYLOAD = 'المورد: شركة الخليج للتوريد\nهوية المفوّض: 784-1985-1234567-1\nالحساب: AE07 0331 2345 6789 0123 456';
const THRESHOLD = NAJEM_CATALOG.routing.threshold_aed;


export default async function LandingPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const app = `/${locale}`;

  return (
    <div dir="rtl" lang="ar">
      {/* Hero: the sky of agents pours into the product. */}
      <section className="relative isolate overflow-hidden px-4 pt-16 sm:pt-20">
        <Constellation className="absolute inset-x-0 top-0 -z-10 aspect-[1200/620] w-full sm:aspect-auto sm:h-[44rem]" />
        <div className="mx-auto grid max-w-5xl grid-cols-3 gap-3 text-center sm:grid-cols-5 text-xs leading-5 sm:text-sm">
          {COMPANIES.map(company => (
            <p key={company.id} className={cn('animate-appear', COMPANY_COLOR[company.id])} style={{ animationDelay: '1s' }}>
              <span className="inline-flex items-center gap-1.5">
                <Pulse className={COMPANY_DOT[company.id]} />
                {company.name_ar.replace(/^نجم لل/, 'ال')}
              </span>
              <span className="block tabular-nums text-mist">{company.agent_count} وكيلاً يعملون</span>
            </p>
          ))}
        </div>

        <div className="relative mx-auto mt-28 max-w-3xl text-center sm:mt-28">
          <div aria-hidden className="absolute inset-x-0 -inset-y-10 -z-10 rounded-full bg-night/70 blur-3xl" />
          <h1 className="text-balance text-[2.1rem] font-semibold leading-[1.35] tracking-tight sm:text-[3.4rem] sm:leading-[1.25]">
            سير عمل شركتك، يبنيه {AGENTS_CATALOG.length} وكيلاً ذكياً
          </h1>
          <p className="mx-auto mt-5 max-w-xl text-pretty text-base leading-8 text-mist sm:text-lg">
            صِف ما تريد أتمتته بالعربية. يختار نجم الوكلاء من شركاته الخمس: المالية، والقانونية، والعمليات والموارد البشرية، والتسويق، والعقارات، ويُبقي العقود والقضايا على نموذج قضائي يعمل محلياً، ويعرض عليك كل فاتورة تتجاوز حد الاعتماد.
          </p>
          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            <Link href={`${app}/workflow`} className="rounded-[14px] bg-accent px-6 py-3 text-sm font-semibold text-night shadow-glow transition-colors hover:bg-accent-hover">
              ابنِ سير عمل
            </Link>
            <Link href={`${app}/invoices/audit`} className="rounded-[14px] bg-glass px-6 py-3 text-sm font-semibold text-ink shadow-raised-sm transition-colors hover:bg-white/[0.07]">
              دقّق فاتورة
            </Link>
          </div>
        </div>

        {/* The product, as it answers the legal prompt. */}
        <figure className="relative mx-auto mt-20 max-w-5xl rounded-panel bg-abyss/80 p-3 shadow-raised backdrop-blur-xl sm:mt-28 sm:p-4">
          <div className="rounded-[20px] bg-night/70 p-4 shadow-well sm:p-6">
            <div className="flex flex-wrap items-center gap-3">
              <p className="min-w-0 flex-1 truncate rounded-[14px] bg-glass px-4 py-3 text-sm text-ink/85">{LEGAL_PROMPT}</p>
              <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold text-gold ring-1 ring-gold/40">
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden />
                {DAG.engine.badge_ar}
              </span>
            </div>
            <ol className="mt-5 grid grid-cols-[minmax(0,1fr)] gap-2 sm:grid-cols-3 lg:grid-cols-6" aria-label="مراحل سير العمل">
              {DAG.stages.map(stage => (
                <li key={stage.key} className={cn('min-w-0 rounded-[14px] p-3', stage.key === 'agent_core' ? 'bg-accent/10 ring-1 ring-accent/40' : 'bg-glass')}>
                  <span className="block text-[11px] tabular-nums text-mist">المرحلة {stage.order}</span>
                  <span className="mt-1 block truncate text-sm font-semibold">{stage.title_ar}</span>
                </li>
              ))}
            </ol>
            <ul className="mt-4 flex flex-wrap gap-2" aria-label="الوكلاء المختارون">
              {DAG.agents.map(agent => (
                <li key={agent.id} className="inline-flex max-w-full items-center gap-2 rounded-full bg-glass px-3 py-1.5 text-xs">
                  <span className={cn('h-1.5 w-1.5 shrink-0 rounded-full', COMPANY_DOT[agent.company])} aria-hidden />
                  <span className="truncate">{agent.name_ar}</span>
                  <span className="shrink-0 font-mono text-[10px] text-mist" dir="ltr">{agent.id}</span>
                </li>
              ))}
            </ul>
          </div>
          <figcaption className="px-2 pt-3 text-center text-xs text-mist">ردّ نجم الفعلي على طلب قانوني: ست مراحل، ووكلاء من الشركة القضائية، ومعالجة محلية.</figcaption>
        </figure>
      </section>

      {/* The five companies, in place of a logo wall. */}
      <section aria-labelledby="companies" className="mx-auto mt-24 w-[min(72rem,calc(100%-2rem))]">
        <h2 id="companies" className="sr-only">شركات نجم الخمس</h2>
        <ul className="grid grid-cols-[minmax(0,1fr)] gap-px overflow-hidden rounded-panel bg-white/[0.06] sm:grid-cols-2 lg:grid-cols-5">
          {COMPANIES.map(company => (
            <li key={company.id} className="bg-night p-6">
              <p className="flex items-baseline gap-3">
                <span className={cn('min-w-0 flex-1 text-base font-semibold', COMPANY_COLOR[company.id])}>{company.name_ar}</span>
                <span className="shrink-0 text-sm tabular-nums text-mist">{company.agent_count}</span>
              </p>
              <ul className="mt-4 flex flex-col gap-2 text-sm text-ink/80">
                {agentsByCompany(company.id).slice(0, 4).map(agent => (
                  <li key={agent.id} className="truncate">{agent.name_ar}</li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      </section>

      {/* What Najem is: three answers, each beside a real output. */}
      <section aria-labelledby="what" className="scroll-mt-28 mx-auto mt-32 w-[min(72rem,calc(100%-2rem))]">
        <h2 id="what" className="text-balance text-3xl font-semibold leading-snug sm:text-4xl">ما الذي يفعله نجم؟</h2>
        <p className="mt-4 max-w-2xl text-base leading-8 text-mist">منسّق واحد يقرأ طلبك، ويختار من يعمل عليه، ويحمي بياناتك، ويترك القرار المالي الكبير لك.</p>
        <div className="mt-10">
          <WhatIsTabs
            tabs={[
              {
                key: 'route',
                title: 'يختار الوكلاء المناسبين',
                body: `يقارن طلبك بكلمات كل وكيل من الـ${AGENTS_CATALOG.length}، ويختار حتى أربعة منهم لتنفيذ العمل.`,
                panel: (
                  <div>
                    <p className="text-sm text-mist">«{FINANCE_PROMPT}»</p>
                    <ul className="mt-5 flex flex-col gap-2">
                      {FINANCE_AGENTS.map(agent => (
                        <li key={agent.id} className="flex items-center gap-3 rounded-[14px] bg-glass px-4 py-3">
                          <span className={cn('h-2 w-2 shrink-0 rounded-full', COMPANY_DOT[agent.company])} aria-hidden />
                          <span className="min-w-0 flex-1 truncate text-sm">{agent.name_ar}</span>
                          <span className="shrink-0 text-xs text-mist">{agent.matched.slice(0, 2).join('، ')}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ),
              },
              {
                key: 'privacy',
                title: 'يخفي البيانات الحساسة أولاً',
                body: 'تُخفى أرقام الهوية الإماراتية والحسابات المصرفية قبل أن يرى أي نموذج النص.',
                panel: (
                  <div className="grid grid-cols-[minmax(0,1fr)] gap-4 sm:grid-cols-2">
                    <div>
                      <p className="mb-2 text-xs text-mist">ما يصل إلى نجم</p>
                      <pre className="whitespace-pre-wrap rounded-[14px] bg-glass p-4 font-sans text-sm leading-7" dir="rtl">{RAW_PAYLOAD}</pre>
                    </div>
                    <div>
                      <p className="mb-2 text-xs text-accent">ما يراه النموذج</p>
                      <pre className="whitespace-pre-wrap rounded-[14px] bg-accent/[0.07] p-4 font-sans text-sm leading-7 ring-1 ring-accent/30" dir="rtl">{maskSensitive(RAW_PAYLOAD)}</pre>
                    </div>
                  </div>
                ),
              },
              {
                key: 'gate',
                title: 'يعرض القرار الكبير عليك',
                body: `ما لا يتجاوز ${THRESHOLD.toLocaleString('en-US')} درهم يُعتمد تلقائياً، وما يتجاوزه يُرسل إلى الإدارة عبر واتساب قبل الترحيل.`,
                panel: <GateMeter />,
              },
            ]}
          />
        </div>
      </section>

      {/* Real outputs, each at the size its content needs. */}
      <section aria-labelledby="outputs" className="scroll-mt-28 mx-auto mt-32 w-[min(72rem,calc(100%-2rem))]">
        <h2 id="outputs" className="text-balance text-3xl font-semibold leading-snug sm:text-4xl">ما يسلّمه نجم لفريقك</h2>
        <div className="mt-10 grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-6">
          <article className="rounded-panel bg-glass p-6 shadow-raised lg:col-span-4">
            <h3 className="text-lg font-semibold">فاتورة مدققة بضريبة 5%</h3>
            <table className="mt-5 w-full text-sm">
              <tbody>
                {ABOVE.lines.map(line => (
                  <tr key={line.description} className="border-b border-white/[0.06]">
                    <td className="py-2.5 text-ink/85">{line.description}</td>
                    <td className="py-2.5 text-end tabular-nums text-mist" dir="ltr">{formatAed(line.net)}</td>
                  </tr>
                ))}
                <tr>
                  <td className="pt-3 text-mist">ضريبة القيمة المضافة</td>
                  <td className="pt-3 text-end tabular-nums text-mist" dir="ltr">{formatAed(ABOVE.vat_total)}</td>
                </tr>
                <tr>
                  <td className="pt-2 font-semibold">الإجمالي</td>
                  <td className="pt-2 text-end text-lg font-semibold tabular-nums" dir="ltr">{formatAed(ABOVE.grand_total)} AED</td>
                </tr>
              </tbody>
            </table>
          </article>
          <article className="flex flex-col rounded-panel bg-glass p-6 shadow-raised lg:col-span-2">
            <h3 className="text-lg font-semibold">طلب اعتماد على واتساب</h3>
            <div className="mt-5 flex-1 rounded-[18px] rounded-tr-md bg-[#0F3B33] p-4 text-sm leading-7 text-[#E3F7EF]">
              <MessageCircle className="mb-2 h-4 w-4 text-emerald-300" aria-hidden />
              فاتورة بقيمة {formatAed(ABOVE.grand_total)} درهم تتجاوز حد الاعتماد. يرجى المراجعة قبل الترحيل.
            </div>
          </article>
          <article className="rounded-panel bg-glass p-6 shadow-raised lg:col-span-3">
            <h3 className="text-lg font-semibold">قيد محاسبي متوازن</h3>
            <dl className="mt-5 flex flex-col gap-3 text-sm">
              <div className="flex items-baseline gap-3 text-xs text-mist">
                <dt className="min-w-0 flex-1">الحساب</dt>
                <dd className="w-[4.75rem] shrink-0 text-end sm:w-28">مدين</dd>
                <dd className="w-[4.75rem] shrink-0 text-end sm:w-28">دائن</dd>
              </div>
              {(
                [
                  ['5100 المشتريات', ABOVE.subtotal, 0],
                  ['1410 ضريبة المدخلات', ABOVE.vat_total, 0],
                  ['2100 الموردون', 0, ABOVE.grand_total],
                ] as const
              ).map(([account, debit, credit]) => (
                <div key={account} className="flex items-baseline gap-3">
                  <dt className="min-w-0 flex-1 truncate text-ink/85">{account}</dt>
                  <dd className="w-24 shrink-0 text-end tabular-nums text-mist sm:w-28" dir="ltr">{debit ? formatAed(debit) : '—'}</dd>
                  <dd className="w-24 shrink-0 text-end tabular-nums text-mist sm:w-28" dir="ltr">{credit ? formatAed(credit) : '—'}</dd>
                </div>
              ))}
            </dl>
          </article>
          <article className="rounded-panel bg-glass p-6 shadow-raised lg:col-span-3">
            <h3 className="text-lg font-semibold">ملف قضائي يُعالج محلياً</h3>
            <p className="mt-3 text-sm leading-7 text-mist">
              كلمات مثل {DAG.legal_keywords.map(word => `«${word}»`).join(' و')} تحوّل المعالجة إلى نموذج {NAJEM_CATALOG.routing.local_model} المحلي تلقائياً.
            </p>
            <ul className="mt-4 flex flex-col gap-2">
              {DAG.agents.slice(0, 3).map(agent => (
                <li key={agent.id} className="flex items-center gap-2 text-sm">
                  <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-gold" aria-hidden />
                  <span className="truncate">{agent.name_ar}</span>
                </li>
              ))}
            </ul>
          </article>
        </div>
      </section>

      {/* A real sequence, so it is numbered. */}
      <section id="how" aria-labelledby="how-title" className="mx-auto mt-32 w-[min(72rem,calc(100%-2rem))] scroll-mt-28">
        <h2 id="how-title" className="text-balance text-3xl font-semibold leading-snug sm:text-4xl">كيف يعمل نجم</h2>
        <ol className="mt-10 grid grid-cols-[minmax(0,1fr)] gap-8 sm:grid-cols-3">
          {[
            ['صِف ما تريد', 'اكتب الطلب كما تشرحه لزميل: «دقّق فواتير الموردين ورحّلها».'],
            ['راجع المسار', 'يظهر المسار بمراحله الست والوكلاء المختارين، ويمكنك تثبيت غيرهم أو تشغيله تجريبياً.'],
            ['اعتمد وشغّل', 'يرحّل نجم ما يقع ضمن الحد، ويرسل الباقي إليك عبر واتساب للاعتماد.'],
          ].map(([title, body], index) => (
            <li key={title} className="border-t border-white/10 pt-5">
              <span className="text-sm tabular-nums text-accent">{index + 1}</span>
              <h3 className="mt-2 text-lg font-semibold">{title}</h3>
              <p className="mt-2 text-sm leading-7 text-mist">{body}</p>
            </li>
          ))}
        </ol>
      </section>

      <section aria-labelledby="cta" className="mx-auto mt-32 w-[min(48rem,calc(100%-2rem))] text-center">
        <h2 id="cta" className="text-balance text-3xl font-semibold leading-snug sm:text-4xl">جرّب نجم على طلب من عملك</h2>
        <p className="mt-4 text-base leading-8 text-mist">لا يلزم تسجيل. اكتب طلباً وشاهد المسار والوكلاء خلال ثوانٍ.</p>
        <Link href={`${app}/workflow`} className="mt-8 inline-block rounded-[14px] bg-accent px-7 py-3 text-sm font-semibold text-night shadow-glow transition-colors hover:bg-accent-hover">
          ابنِ سير عمل
        </Link>
      </section>
    </div>
  );
}

function GateMeter() {
  const max = 60000;
  const rows = [
    { label: 'فاتورة من بندين', totals: BELOW },
    { label: 'بعد إضافة استئجار رافعة', totals: ABOVE },
  ];
  return (
    <div className="flex flex-col gap-6">
      {rows.map(({ label, totals }) => {
        const escalate = totals.decision === 'ESCALATE_WHATSAPP';
        return (
          <div key={label}>
            <p className="flex items-baseline gap-3 text-sm">
              <span className="min-w-0 flex-1 truncate text-ink/85">{label}</span>
              <span className="shrink-0 tabular-nums" dir="ltr">{formatAed(totals.grand_total)} AED</span>
            </p>
            <div className="relative mt-3 h-2.5 rounded-full bg-white/[0.06]">
              <div
                className={cn('h-full rounded-full', escalate ? 'bg-amber-300' : 'bg-emerald-300')}
                style={{ width: `${Math.min(100, (totals.grand_total / max) * 100)}%` }}
              />
              <span aria-hidden className="absolute -top-1.5 h-5 w-px bg-ink/70" style={{ insetInlineStart: `${(THRESHOLD / max) * 100}%` }} />
            </div>
            <p className={cn('mt-2 text-xs', escalate ? 'text-amber-300' : 'text-emerald-300')}>
              {escalate ? 'يُرسل إلى الإدارة عبر واتساب' : 'يُعتمد ويُرحّل تلقائياً'}
            </p>
          </div>
        );
      })}
      <p className="text-xs text-mist">الخط الأبيض: حد الاعتماد {THRESHOLD.toLocaleString('en-US')} درهم.</p>
    </div>
  );
}
