import type { Metadata } from 'next';
import Link from 'next/link';
import { Check } from 'lucide-react';
import { tr } from '@/lib/i18n';
import { activePlans } from '@/lib/plans';
import { planText } from '@/lib/plans-i18n';
import { cn } from '@/lib/utils';
import { indexable } from '@/lib/seo/site';
import { SceneBackdrop } from '@/components/landing/desert/Scene';

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  return {
    title: tr(locale, 'الباقات والأسعار', 'Plans and pricing'),
    description: tr(locale, 'باقات نجم للذكاء الاصطناعي الشهرية، تبدأ من 200 درهم.', 'Najem AI monthly plans, from AED 200.'),
    ...indexable(locale, '/plans'),
  };
}

// Prices are set by the administrator and read on every visit.
export const dynamic = 'force-dynamic';

const PRICES = { ar: new Intl.NumberFormat('ar-AE-u-nu-latn'), en: new Intl.NumberFormat('en-AE') };

export default async function PlansPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const english = locale === 'en';
  const PRICE = english ? PRICES.en : PRICES.ar;
  const plans = await activePlans();
  const from = plans.length ? Math.min(...plans.map(plan => plan.price_aed)) : null;

  return (
    <div dir={english ? 'ltr' : 'rtl'} lang={english ? 'en' : 'ar'} className="mx-auto w-[min(68rem,calc(100%-1.5rem))] pb-24 pt-16">
      {/* Dusk over the dunes, behind the whole page. */}
      <SceneBackdrop scene="plans" />
      <header className="mx-auto max-w-2xl text-center">
        <h1 className="text-balance text-4xl font-semibold leading-snug sm:text-5xl sm:leading-snug">
          {tr(locale, 'باقة لكل حجم من الأعمال', 'A plan for every size of business')}
        </h1>
        <p className="mt-5 text-pretty text-base leading-8 text-mist sm:text-lg">
          {english
            ? `A monthly subscription with no annual contract${from === null ? '' : `, from AED ${PRICE.format(from)}`}. Choose your plan in your account settings; it turns on once payment is confirmed.`
            : `اشتراك شهري بلا عقد سنوي${from === null ? '' : `، يبدأ من ${PRICE.format(from)} درهم`}. اختر الباقة من إعدادات حسابك، وتُفعّل بعد تأكيد الدفع.`}
        </p>
      </header>

      {plans.length === 0 ? (
        <p className="mt-16 text-center text-mist">{tr(locale, 'تعذر تحميل الباقات الآن. حدّث الصفحة بعد قليل.', 'Plans couldn’t be loaded right now. Refresh the page shortly.')}</p>
      ) : (
        <ul className="mt-14 grid items-stretch gap-5 md:grid-cols-3">
          {plans.map(plan => (
            <li
              key={plan.id}
              className={cn(
                'flex flex-col gap-5 rounded-panel bg-glass p-6 shadow-raised backdrop-blur-md',
                plan.recommended && 'ring-1 ring-accent/60 md:-my-3 md:py-9',
              )}
            >
              <div>
                <p className={cn('h-6 text-sm font-semibold text-accent', !plan.recommended && 'invisible')}>
                  {tr(locale, 'الأنسب لأغلب الشركات', 'Best for most businesses')}
                </p>
                <h2 className="mt-1 text-2xl font-semibold">{planText(locale, plan.name_ar)}</h2>
                <p className="mt-2 text-sm leading-7 text-mist">{planText(locale, plan.audience_ar)}</p>
              </div>
              <p className="flex items-baseline gap-2">
                {english && <span className="text-sm text-mist">AED</span>}
                <span className="text-5xl font-semibold tabular-nums tracking-tight">{PRICE.format(plan.price_aed)}</span>
                <span className="text-sm text-mist">{tr(locale, 'درهم في الشهر', 'a month')}</span>
              </p>
              <ul className="flex flex-1 flex-col gap-2.5 text-sm leading-7 text-ink/90">
                {plan.features.map(feature => (
                  <li key={feature} className="flex gap-2">
                    <Check className="mt-1.5 h-4 w-4 shrink-0 text-accent" aria-hidden />
                    <span>{planText(locale, feature)}</span>
                  </li>
                ))}
              </ul>
              <Link
                href={`/${locale}/account#plan`}
                className={cn(
                  'rounded-[14px] px-4 py-3 text-center text-sm font-semibold transition-colors',
                  plan.recommended
                    ? 'bg-accent text-night shadow-glow hover:bg-accent-hover active:bg-accent-press'
                    : 'bg-glass text-ink shadow-raised-sm hover:bg-tint/[0.07]',
                )}
              >
                {english ? `Get the ${planText(locale, plan.name_ar)} plan` : `اطلب باقة ${plan.name_ar}`}
              </Link>
            </li>
          ))}
        </ul>
      )}

      {english ? (
        <p className="mx-auto mt-12 max-w-2xl text-center text-sm leading-7 text-mist">
          Prices are in UAE dirhams (AED) and exclude 5% VAT. For an organisation with more than 20 users, email us at{' '}
          <a href="mailto:admin@najemai.ae" dir="ltr" className="text-accent underline underline-offset-4 hover:no-underline">admin@najemai.ae</a>.
        </p>
      ) : (
        <p className="mx-auto mt-12 max-w-2xl text-center text-sm leading-7 text-mist">
          الأسعار بالدرهم الإماراتي ولا تشمل ضريبة القيمة المضافة (5%). لمنشأة أكبر من 20 مستخدماً راسلنا على{' '}
          <a href="mailto:admin@najemai.ae" dir="ltr" className="text-accent underline underline-offset-4 hover:no-underline">admin@najemai.ae</a>.
        </p>
      )}
    </div>
  );
}
