import { cn } from '@/lib/utils';
import type { Usage } from '@/types/account';

const COUNT = new Intl.NumberFormat('ar-AE-u-nu-latn');

/** What the account has used against its plan's limits, and what the plan leaves out. */
export function PlanUsage({ usage }: { usage: Usage }) {
  if (usage.unlimited) {
    return <p className="text-sm leading-7 text-mist">حساب المسؤول لا تنطبق عليه حدود الباقات.</p>;
  }

  return (
    <div className="flex flex-col gap-3 rounded-2xl bg-night/40 p-4 shadow-well">
      <h3 className="text-sm font-semibold">
        {usage.tier === 'trial' ? 'استخدامك في التجربة المجانية' : `استخدامك في باقة ${usage.tier_name}`}
      </h3>
      {usage.team_owner && <p className="text-xs leading-6 text-mist">تعمل ضمن باقة {usage.team_owner}، والحدود محسوبة على الفريق كله.</p>}
      {usage.seats && usage.seats.limit !== null && usage.seats.limit > 1 && (
        <Meter label="المستخدمون" used={usage.seats.used} limit={usage.seats.limit} />
      )}
      <Meter label="مسارات الأتمتة المحفوظة" used={usage.workflows.used} limit={usage.workflows.limit} />
      <Meter label="فواتير الشراء هذا الشهر" used={usage.invoices.used} limit={usage.invoices.limit} />
      {usage.files && usage.files.limit !== 0 && <Meter label="ملفات المنشأة" used={usage.files.used} limit={usage.files.limit} />}
      {(!usage.legal || !usage.whatsapp || usage.files?.limit === 0) && (
        <ul className="flex flex-col gap-1 text-xs leading-6 text-mist">
          {usage.files?.limit === 0 && <li>ملفات المنشأة وذاكرتها: من باقة الأعمال فأعلى.</li>}
          {!usage.legal && <li>السياق القانوني على النموذج المحلي: من باقة الأعمال فأعلى.</li>}
          {!usage.whatsapp && <li>تصعيد الاعتماد عبر واتساب: في باقة المؤسسات.</li>}
        </ul>
      )}
    </div>
  );
}

function Meter({ label, used, limit }: { label: string; used: number; limit: number | null }) {
  const full = limit !== null && used >= limit;
  const share = limit === null || limit === 0 ? 0 : Math.min(100, Math.round((used / limit) * 100));

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-baseline gap-3 text-sm">
        <span className="min-w-0 flex-1 truncate text-ink">{label}</span>
        <span className={cn('shrink-0 whitespace-nowrap tabular-nums', full ? 'text-red-300' : 'text-mist')}>
          {limit === null ? `${COUNT.format(used)} · بلا حد` : `${COUNT.format(used)} من ${COUNT.format(limit)}`}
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
      {full && <p className="text-xs text-red-300">بلغت الحد. اختر باقة أعلى لتكمل.</p>}
    </div>
  );
}
