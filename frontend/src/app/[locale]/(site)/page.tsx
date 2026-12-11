import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import Link from 'next/link';
import { MessageCircle, ShieldCheck } from 'lucide-react';
import { ScenePage } from '@/components/landing/desert/Scene';
import type { SceneKey } from '@/components/landing/desert/scenes';
import { WhatIsTabs } from '@/components/landing/WhatIsTabs';
import { COMPANIES, NAJEM_CATALOG, agentsByCompany } from '@/lib/agents/catalog';
import { COMPANY_DOT, COMPANY_SHORT, COMPANY_SHORT_EN } from '@/lib/agents/companyStyle';
import { buildDag, selectAgents } from '@/lib/agents/semanticRouter';
import { DIRECTION, tr } from '@/lib/i18n';
import { calculateInvoice, formatAed } from '@/lib/invoices/invoiceMath';
import type { LandingCopy } from '@/lib/landing/copy';
import { siteCopy, siteLocale } from '@/lib/landing/site';
import { maskSensitive } from '@/lib/privacy/mask';
import { cn } from '@/lib/utils';
import { indexable } from '@/lib/seo/site';
import type { CompanyId } from '@/types/automation';

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  return { title: { absolute: siteCopy(locale).meta.title }, ...indexable(locale, '') };
}

// Everything shown below is produced by the same code the app runs.
const PRICES = [
  { quantity: 10, unit_price: 3000, taxable: true },
  { quantity: 1, unit_price: 12857.14, taxable: true },
  { quantity: 1, unit_price: 9523.81, taxable: true },
];
const THRESHOLD = NAJEM_CATALOG.routing.threshold_aed;

// Each company has its own hour of the day and its own picture.
const COMPANY_SCENE: Record<CompanyId, SceneKey> = {
  finance: 'finance',
  legal: 'legal',
  operations: 'operations',
  marketing: 'marketing',
  real_estate: 'realestate',
};

const HEADING = 'text-balance text-3xl font-semibold leading-snug sm:text-4xl';
const WIDE = 'mt-14 lg:mt-4';

export default async function LandingPage({ params }: { params: Promise<{ locale: string }> }) {
  const locale = siteLocale((await params).locale);
  const english = locale === 'en';
  const t = siteCopy(locale);
  // The app is Arabic, so links into it always go to its Arabic pages.
  const app = `/${locale}`;

  const dag = buildDag(t.product.prompt, NAJEM_CATALOG);
  const financeAgents = selectAgents(t.what.routePrompt, NAJEM_CATALOG);
  const lines = PRICES.map((price, index) => ({ ...price, description: t.lines[index] }));
  const below = calculateInvoice(lines.slice(0, 2));
  const above = calculateInvoice(lines);
  const agentName = (agent: { name_ar: string; name_en: string }) => (english ? agent.name_en : agent.name_ar);
  const companyName = (id: CompanyId) => (english ? COMPANY_SHORT_EN[id] : COMPANY_SHORT[id]);
  const hours = english
    ? ['Dawn', 'Early morning', 'Mid-morning', 'Noon', 'Afternoon', 'Before sunset', 'Dusk', 'Night']
    : ['الفجر', 'أول الصباح', 'الضحى', 'الظهيرة', 'العصر', 'قبيل الغروب', 'الغسق', 'الليل'];

  // What sits under each company's own page.
  const under: Partial<Record<CompanyId, { deep: number; note?: [string, string]; wide?: ReactNode }>> = {
    finance: {
      deep: 0.5,
      wide: (
        <div className={WIDE}>
          {/* Real outputs, each at the size its content needs. */}
          <h2 id="outputs" className={cn(HEADING, 'scroll-mt-28')}>{t.outputs.title}</h2>
          <div className="mt-10 grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-6">
            <article className="rounded-panel bg-glass p-6 shadow-raised backdrop-blur-md lg:col-span-4">
              <h3 className="text-lg font-semibold">{t.outputs.invoice}</h3>
              <table className="mt-5 w-full text-sm">
                <tbody>
                  {above.lines.map(line => (
                    <tr key={line.description} className="border-b border-tint/[0.06]">
                      <td className="py-2.5 text-ink/85">{line.description}</td>
                      <td className="py-2.5 text-end tabular-nums text-mist" dir="ltr">{formatAed(line.net)}</td>
                    </tr>
                  ))}
                  <tr>
                    <td className="pt-3 text-mist">{t.outputs.vat}</td>
                    <td className="pt-3 text-end tabular-nums text-mist" dir="ltr">{formatAed(above.vat_total)}</td>
                  </tr>
                  <tr>
                    <td className="pt-2 font-semibold">{t.outputs.total}</td>
                    <td className="pt-2 text-end text-lg font-semibold tabular-nums" dir="ltr">{formatAed(above.grand_total)} AED</td>
                  </tr>
                </tbody>
              </table>
            </article>
            <article className="flex flex-col rounded-panel bg-glass p-6 shadow-raised backdrop-blur-md lg:col-span-2">
              <h3 className="text-lg font-semibold">{t.outputs.whatsapp}</h3>
              <div className="mt-5 flex-1 rounded-[18px] rounded-ss-md bg-[#0F3B33] p-4 text-sm leading-7 text-[#E3F7EF]">
                <MessageCircle className="mb-2 h-4 w-4 text-emerald-300" aria-hidden />
                {t.outputs.whatsappText(formatAed(above.grand_total))}
              </div>
            </article>
            <article className="rounded-panel bg-glass p-6 shadow-raised backdrop-blur-md lg:col-span-6">
              <h3 className="text-lg font-semibold">{t.outputs.ledger}</h3>
              <dl className="mt-5 flex flex-col gap-3 text-sm">
                <div className="flex items-baseline gap-3 text-xs text-mist">
                  <dt className="min-w-0 flex-1">{t.outputs.account}</dt>
                  <dd className="w-[4.75rem] shrink-0 text-end sm:w-28">{t.outputs.debit}</dd>
                  <dd className="w-[4.75rem] shrink-0 text-end sm:w-28">{t.outputs.credit}</dd>
                </div>
                {(
                  [
                    [t.outputs.accounts[0], above.subtotal, 0],
                    [t.outputs.accounts[1], above.vat_total, 0],
                    [t.outputs.accounts[2], 0, above.grand_total],
                  ] as const
                ).map(([account, debit, credit]) => (
                  <div key={account} className="flex items-baseline gap-3">
                    <dt className="min-w-0 flex-1 truncate text-ink/85">{account}</dt>
                    <dd className="w-[4.75rem] shrink-0 text-end tabular-nums text-mist sm:w-28" dir="ltr">{debit ? formatAed(debit) : '—'}</dd>
                    <dd className="w-[4.75rem] shrink-0 text-end tabular-nums text-mist sm:w-28" dir="ltr">{credit ? formatAed(credit) : '—'}</dd>
                  </div>
                ))}
              </dl>
            </article>
          </div>
        </div>
      ),
    },
    legal: {
      deep: 0.5,
      wide: (
        <div className={cn(WIDE, 'grid grid-cols-[minmax(0,1fr)] gap-4')}>
          {/* The product, as it answers the legal prompt. */}
          <figure id="product" aria-label={t.product.label} className="scroll-mt-28 rounded-panel bg-abyss/80 p-3 shadow-raised backdrop-blur-xl sm:p-4">
            <div className="rounded-[20px] bg-night/70 p-4 shadow-well sm:p-6">
              <div className="flex flex-wrap items-center gap-3">
                <p className="min-w-0 flex-1 truncate rounded-[14px] bg-glass px-4 py-3 text-sm text-ink/85">{t.product.prompt}</p>
                <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold text-gold ring-1 ring-gold/40">
                  <ShieldCheck className="h-3.5 w-3.5" aria-hidden />
                  {dag.engine.mode === 'ollama_local' ? t.product.localBadge : t.product.cloudBadge}
                </span>
              </div>
              <ol className="mt-5 grid grid-cols-[minmax(0,1fr)] gap-2 sm:grid-cols-3 lg:grid-cols-6" aria-label={t.product.stages}>
                {dag.stages.map(stage => (
                  <li key={stage.key} className={cn('min-w-0 rounded-[14px] p-3', stage.key === 'agent_core' ? 'bg-accent/10 ring-1 ring-accent/40' : 'bg-glass')}>
                    <span className="block text-[11px] tabular-nums text-mist">{t.product.stage(stage.order)}</span>
                    <span className="mt-1 block truncate text-sm font-semibold">{english ? stage.title_en : stage.title_ar}</span>
                  </li>
                ))}
              </ol>
              <ul className="mt-4 flex flex-wrap gap-2" aria-label={t.product.agents}>
                {dag.agents.map(agent => (
                  <li key={agent.id} className="inline-flex max-w-full items-center gap-2 rounded-full bg-glass px-3 py-1.5 text-xs">
                    <span className={cn('h-1.5 w-1.5 shrink-0 rounded-full', COMPANY_DOT[agent.company])} aria-hidden />
                    <span className="truncate">{agentName(agent)}</span>
                    <span className="shrink-0 font-mono text-[10px] text-mist" dir="ltr">{agent.id}</span>
                  </li>
                ))}
              </ul>
            </div>
            <figcaption className="px-2 pt-3 text-center text-xs text-mist">{t.product.caption}</figcaption>
          </figure>
          <article className="rounded-panel bg-glass p-6 shadow-raised backdrop-blur-md">
            <h3 className="text-lg font-semibold">{t.outputs.legal}</h3>
            <p className="mt-3 max-w-3xl text-sm leading-7 text-mist">{t.outputs.legalBody(dag.legal_keywords)}</p>
            <ul className="mt-4 flex flex-col gap-2">
              {dag.agents.slice(0, 3).map(agent => (
                <li key={agent.id} className="flex items-center gap-2 text-sm">
                  <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-gold" aria-hidden />
                  <span className="truncate">{agentName(agent)}</span>
                </li>
              ))}
            </ul>
          </article>
        </div>
      ),
    },
    operations: {
      deep: 0.45,
      wide: (
        <div className={WIDE}>
          {/* A real sequence, so it is numbered. */}
          <h2 id="how" className={cn(HEADING, 'scroll-mt-28')}>{t.how.title}</h2>
          <ol className="mt-10 grid grid-cols-[minmax(0,1fr)] gap-4 sm:grid-cols-3">
            {t.how.steps.map(([title, body], index) => (
              <li key={title} className="rounded-panel bg-glass p-6 shadow-raised backdrop-blur-md">
                <span className="text-sm tabular-nums text-accent">{index + 1}</span>
                <h3 className="mt-2 text-lg font-semibold">{title}</h3>
                <p className="mt-2 text-sm leading-7 text-mist">{body}</p>
              </li>
            ))}
          </ol>
        </div>
      ),
    },
    marketing: { deep: 0, note: [t.hero.beat2Title, t.hero.beat2Body] },
    real_estate: { deep: 0, note: [t.hero.beat3Title, t.hero.beat3Body] },
  };

  return (
    <div dir={DIRECTION[locale]} lang={locale}>
      <ScenePage
        id="top"
        scene="home"
        name={tr(locale, 'الرئيسية', 'Home')}
        time={hours[0]}
        label={t.hero.label}
        side={
          <>
            <p className="text-sm font-semibold text-gold">{t.hero.label}</p>
            <h1 className="mt-4 text-balance text-4xl font-semibold leading-snug sm:text-6xl sm:leading-[1.25]">{t.hero.title}</h1>
            <p className="mt-6 text-pretty text-base leading-8 text-ink/90 sm:text-lg sm:leading-9">{t.hero.lead}</p>
            <Link
              href={`${app}/invoices/audit`}
              className="mt-8 inline-block rounded-[14px] bg-accent px-7 py-3 text-sm font-semibold text-night shadow-glow transition-colors hover:bg-accent-hover active:bg-accent-press"
            >
              {t.hero.action}
            </Link>
          </>
        }
      />

      {/* The five companies, one page of the day each. */}
      {COMPANIES.map((company, index) => {
        const extra = under[company.id];
        return (
          <ScenePage
            key={company.id}
            id={company.id.replace('_', '-')}
            scene={COMPANY_SCENE[company.id]}
            name={companyName(company.id)}
            time={hours[index + 1]}
            deep={extra?.deep}
            label={english ? company.name_en : company.name_ar}
            side={
              <>
                <p className="flex items-center gap-2 text-sm text-gold">
                  <span className={cn('h-2 w-2 shrink-0 rounded-full', COMPANY_DOT[company.id])} aria-hidden />
                  <span className="tabular-nums">{t.hero.agentsLabel(company.agent_count)}</span>
                </p>
                <h2 className="mt-3 text-balance text-4xl font-semibold leading-snug sm:text-5xl sm:leading-snug">{english ? company.name_en : company.name_ar}</h2>
                <ul className="mt-6 flex flex-col gap-2 text-base text-ink/90">
                  {agentsByCompany(company.id).slice(0, 4).map(agent => (
                    <li key={agent.id} className="truncate">{agentName(agent)}</li>
                  ))}
                </ul>
                {extra?.note && (
                  <div className="mt-8 border-t border-gold/25 pt-5">
                    <h3 className="text-balance text-lg font-semibold leading-8">{extra.note[0]}</h3>
                    <p className="mt-2 text-sm leading-7 text-mist">{extra.note[1]}</p>
                  </div>
                )}
              </>
            }
          >
            {extra?.wide}
          </ScenePage>
        );
      })}

      {/* What Najem is: three answers, each beside a real output. */}
      <ScenePage id="what" scene="plans" name={t.nav.what} time={hours[6]} deep={0.6} label={t.what.title}>
        <h2 className={HEADING}>{t.what.title}</h2>
        <p className="mt-4 max-w-2xl text-base leading-8 text-mist">{t.what.lead}</p>
        <div className="mt-10">
          <WhatIsTabs
            label={t.what.title}
            leftToRight={english}
            tabs={[
              {
                key: 'route',
                title: t.what.routeTitle,
                body: t.what.routeBody,
                panel: (
                  <div>
                    <p className="text-sm text-mist">{english ? `“${t.what.routePrompt}”` : `«${t.what.routePrompt}»`}</p>
                    <ul className="mt-5 flex flex-col gap-2">
                      {financeAgents.map(agent => (
                        <li key={agent.id} className="flex items-center gap-3 rounded-[14px] bg-glass px-4 py-3">
                          <span className={cn('h-2 w-2 shrink-0 rounded-full', COMPANY_DOT[agent.company])} aria-hidden />
                          <span className="min-w-0 flex-1 truncate text-sm">{agentName(agent)}</span>
                          <span className="shrink-0 text-xs text-mist">{agent.matched.slice(0, 2).join(english ? ', ' : '، ')}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ),
              },
              {
                key: 'privacy',
                title: t.what.privacyTitle,
                body: t.what.privacyBody,
                panel: (
                  <div className="grid grid-cols-[minmax(0,1fr)] gap-4 sm:grid-cols-2">
                    <div>
                      <p className="mb-2 text-xs text-mist">{t.what.rawLabel}</p>
                      <pre className="whitespace-pre-wrap rounded-[14px] bg-glass p-4 font-sans text-sm leading-7">{t.what.rawPayload}</pre>
                    </div>
                    <div>
                      <p className="mb-2 text-xs text-accent">{t.what.maskedLabel}</p>
                      <pre className="whitespace-pre-wrap rounded-[14px] bg-accent/[0.07] p-4 font-sans text-sm leading-7 ring-1 ring-accent/30">{maskSensitive(t.what.rawPayload)}</pre>
                    </div>
                  </div>
                ),
              },
              {
                key: 'gate',
                title: t.what.gateTitle,
                body: t.what.gateBody,
                panel: <GateMeter t={t} rows={[{ label: t.what.gateSmall, totals: below }, { label: t.what.gateLarge, totals: above }]} />,
              },
            ]}
          />
        </div>
      </ScenePage>

      <ScenePage
        id="start"
        scene="privacy"
        name={tr(locale, 'ابدأ', 'Start')}
        time={hours[7]}
        label={t.cta.title}
        side={
          <>
            <h2 className={HEADING}>{t.cta.title}</h2>
            <p className="mt-4 text-base leading-8 text-ink/90">{t.cta.body}</p>
            <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-4">
              <Link
                href={`${app}/workflow`}
                className="rounded-[14px] bg-accent px-7 py-3 text-sm font-semibold text-night shadow-glow transition-colors hover:bg-accent-hover active:bg-accent-press"
              >
                {t.cta.action}
              </Link>
              <Link href={`${app}/plans`} className="text-sm text-ink underline underline-offset-4 hover:no-underline">{t.nav.plans}</Link>
              <Link href={`${app}/privacy`} className="text-sm text-ink underline underline-offset-4 hover:no-underline">{t.footer.privacy}</Link>
            </div>
          </>
        }
      />
    </div>
  );
}

type Totals = ReturnType<typeof calculateInvoice>;

function GateMeter({ t, rows }: { t: LandingCopy; rows: { label: string; totals: Totals }[] }) {
  const max = 60000;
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
            <div className="relative mt-3 h-2.5 rounded-full bg-tint/[0.06]">
              <div
                className={cn('h-full rounded-full', escalate ? 'bg-amber-300' : 'bg-emerald-300')}
                style={{ width: `${Math.min(100, (totals.grand_total / max) * 100)}%` }}
              />
              <span aria-hidden className="absolute -top-1.5 h-5 w-px bg-ink/70" style={{ insetInlineStart: `${(THRESHOLD / max) * 100}%` }} />
            </div>
            <p className={cn('mt-2 text-xs', escalate ? 'text-amber-300' : 'text-emerald-300')}>
              {escalate ? t.what.gateEscalate : t.what.gatePass}
            </p>
          </div>
        );
      })}
      <p className="text-xs text-mist">{t.what.gateLine}</p>
    </div>
  );
}
