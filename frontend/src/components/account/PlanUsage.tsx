import { tr } from '@/lib/i18n';
import { planText } from '@/lib/plans-i18n';
import { cn } from '@/lib/utils';
import type { Usage } from '@/types/account';

const COUNT = { ar: new Intl.NumberFormat('ar-AE-u-nu-latn'), en: new Intl.NumberFormat('en-AE') };

/** What the account has used against its plan's limits, and what the plan leaves out. */
export function PlanUsage({ usage, locale }: { usage: Usage; locale: string }) {
  const t = (ar: string, en: string) => tr(locale, ar, en);
  if (usage.unlimited) {
    return <p className="text-sm leading-7 text-mist">{t('حساب المسؤول لا تنطبق عليه حدود الباقات.', 'Plan limits don’t apply to the administrator account.')}</p>;
  }

  return (
    <div className="flex flex-col gap-3 rounded-2xl bg-night/40 p-4 shadow-well">
      <h3 className="text-sm font-semibold">
        {usage.tier === 'trial'
          ? t('استخدامك في التجربة المجانية', 'Your use in the free trial')
          : t(`استخدامك في باقة ${usage.tier_name}`, `Your use on the ${planText(locale, usage.tier_name)} plan`)}
      </h3>
      {usage.team_owner && (
        <p className="text-xs leading-6 text-mist">
          {t(`تعمل ضمن باقة ${usage.team_owner}، والحدود محسوبة على الفريق كله.`, `You work under ${usage.team_owner}’s plan; limits count across the whole team.`)}
        </p>
      )}
      {usage.seats && usage.seats.limit !== null && usage.seats.limit > 1 && (
        <Meter label={t('المستخدمون', 'Users')} used={usage.seats.used} limit={usage.seats.limit} locale={locale} />
      )}
      <Meter label={t('مسارات الأتمتة المحفوظة', 'Saved automation workflows')} used={usage.workflows.used} limit={usage.workflows.limit} locale={locale} />
      <Meter label={t('فواتير الشراء هذا الشهر', 'Purchase invoices this month')} used={usage.invoices.used} limit={usage.invoices.limit} locale={locale} />
      {usage.files && usage.files.limit !== 0 && (
        <Meter label={t('ملفات المنشأة', 'Organisation files')} used={usage.files.used} limit={usage.files.limit} locale={locale} />
      )}
      {(!usage.legal || !usage.whatsapp || usage.files?.limit === 0) && (
        <ul className="flex flex-col gap-1 text-xs leading-6 text-mist">
          {usage.files?.limit === 0 && <li>{t('ملفات المنشأة وذاكرتها: من باقة الأعمال فأعلى.', 'Organisation files and memory: Business plan and above.')}</li>}
          {!usage.legal && <li>{t('الأسئلة القانونية مع ذاكرة المنشأة: من باقة الأعمال فأعلى.', 'Legal questions with organisation memory: Business plan and above.')}</li>}
          {!usage.whatsapp && <li>{t('تصعيد الاعتماد عبر واتساب: في باقة المؤسسات.', 'Approval escalation on WhatsApp: Enterprise plan.')}</li>}
        </ul>
      )}
    </div>
  );
}

function Meter({ label, used, limit, locale }: { label: string; used: number; limit: number | null; locale: string }) {
  const count = locale === 'en' ? COUNT.en : COUNT.ar;
  const full = limit !== null && used >= limit;
  const share = limit === null || limit === 0 ? 0 : Math.min(100, Math.round((used / limit) * 100));

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-baseline gap-3 text-sm">
        <span className="min-w-0 flex-1 truncate text-ink">{label}</span>
        <span className={cn('shrink-0 whitespace-nowrap tabular-nums', full ? 'text-red-300' : 'text-mist')}>
          {limit === null
            ? tr(locale, `${count.format(used)} · بلا حد`, `${count.format(used)} · no limit`)
            : tr(locale, `${count.format(used)} من ${count.format(limit)}`, `${count.format(used)} of ${count.format(limit)}`)}
        </span>
      </div>
      {limit !== null && (
        <div
          role="progressbar"
          aria-label={label}
          aria-valuemin={0}
          aria-valuemax={limit}
          aria-valuenow={Math.min(used, limit)}
          className="h-1.5 overflow-hidden rounded-full bg-night/70"
        >
          <div className={cn('h-full rounded-full', full ? 'bg-red-300' : 'bg-accent')} style={{ width: `${share}%` }} />
        </div>
      )}
      {full && <p className="text-xs text-red-300">{tr(locale, 'بلغت الحد. اختر باقة أعلى لتكمل.', 'You’ve reached the limit. Choose a higher plan to continue.')}</p>}
    </div>
  );
}
