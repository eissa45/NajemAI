'use client';

import { useState } from 'react';
import {
  ArrowRight,
  Building2,
  Calculator,
  Check,
  Cog,
  Mail,
  Megaphone,
  Scale,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { NeuroButton, NeuroCard } from '@/components/neuromorphic/NeuroPrimitives';
import { findAgent } from '@/lib/agents/catalog';
import {
  notifyLabels,
  triggerLabels,
  type NotifyChoice,
  type TriggerChoice,
  type WorkflowSetup,
} from '@/lib/agents/plainWords';
import { AUTOMATION_TEMPLATES, TEMPLATE_AREAS, templateAreaLabel, templateText, type AutomationTemplate, type TemplateArea } from '@/lib/agents/templates';
import { useLocale, useT } from '@/lib/useT';
import { cn } from '@/lib/utils';

const AREA_ICON: Record<TemplateArea, LucideIcon> = {
  marketing: Megaphone,
  real_estate: Building2,
  legal: Scale,
  hr: Users,
  finance: Calculator,
  email: Mail,
  operations: Cog,
};

const AREA_HINT: Record<TemplateArea, string> = {
  marketing: 'حملات، محتوى، عملاء محتملون، تصريح المعلن',
  real_estate: 'إيجاري، ريرا، التحصيل، الصيانة، دائرة الأراضي',
  legal: 'مراجعة العقود والمستندات، الدعاوى، الامتثال',
  hr: 'التعيين، الإقامات، حماية الأجور، نهاية الخدمة',
  finance: 'الفواتير، ضريبة القيمة المضافة، الإقفال، التحصيل',
  email: 'فرز الوارد، العقود والفواتير، المواعيد',
  operations: 'المشتريات، المخزون، الشحن، الجودة',
};

const AREA_HINT_EN: Record<TemplateArea, string> = {
  marketing: 'Campaigns, content, leads, advertiser permit',
  real_estate: 'Ejari, RERA, rent collection, maintenance, Land Department',
  legal: 'Contract and document review, lawsuits, compliance',
  hr: 'Hiring, residency visas, WPS, end of service',
  finance: 'Invoices, VAT, month-end close, collections',
  email: 'Inbox triage, contracts and invoices, appointments',
  operations: 'Purchasing, stock, shipping, quality',
};

// 0 means no ceiling: nothing waits for approval.
const THRESHOLDS = [10_000, 50_000, 100_000, 250_000, 0];

const STEPS = ['المجال', 'المهمة', 'التفاصيل'];
const STEPS_EN = ['Area', 'Task', 'Details'];

/** Three short questions that end in a ready workflow; for people who would rather not type. */
export function AutomationWizard({
  onApply,
  initialThreshold,
}: {
  onApply: (choice: { template: AutomationTemplate; setup: WorkflowSetup; threshold: number }) => void;
  initialThreshold: number;
}) {
  const [step, setStep] = useState(0);
  const [area, setArea] = useState<TemplateArea | null>(null);
  const [template, setTemplate] = useState<AutomationTemplate | null>(null);
  const [trigger, setTrigger] = useState<TriggerChoice>('upload');
  const [notify, setNotify] = useState<NotifyChoice>('whatsapp');
  const [threshold, setThreshold] = useState(initialThreshold);
  const t = useT();
  const locale = useLocale();
  const en = locale === 'en';

  const tasks = area ? AUTOMATION_TEMPLATES.filter(x => x.kind === 'scenario' && x.area === area) : [];

  return (
    <NeuroCard className="flex flex-col gap-5" aria-labelledby="wizard-title">
      <div className="flex flex-wrap items-center gap-3">
        <h2 id="wizard-title" className="me-auto text-base font-bold">{t('أتمتة في ثلاث خطوات', 'Automate in three steps')}</h2>
        <ol className="flex items-center gap-2 text-xs" aria-label={t('الخطوات', 'Steps')}>
          {(en ? STEPS_EN : STEPS).map((label, index) => (
            <li key={label} className="flex items-center gap-2">
              <span
                className={cn(
                  'flex h-6 w-6 items-center justify-center rounded-full tabular-nums',
                  index < step ? 'bg-accent text-night' : index === step ? 'shadow-well text-accent ring-1 ring-accent/50' : 'shadow-well text-mist',
                )}
                aria-current={index === step ? 'step' : undefined}
              >
                {index < step ? <Check className="h-3.5 w-3.5" aria-hidden /> : index + 1}
              </span>
              <span className={index === step ? 'text-ink' : 'text-mist'}>{label}</span>
            </li>
          ))}
        </ol>
      </div>

      {step === 0 && (
        <ul className="grid grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {TEMPLATE_AREAS.map(a => {
            const Icon = AREA_ICON[a];
            const count = AUTOMATION_TEMPLATES.filter(x => x.kind === 'scenario' && x.area === a).length;
            return (
              <li key={a}>
                <button
                  type="button"
                  onClick={() => {
                    setArea(a);
                    setTemplate(null);
                    setStep(1);
                  }}
                  className="flex h-full w-full items-start gap-3 rounded-2xl p-4 text-start shadow-raised-sm transition-shadow hover:shadow-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                >
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-accent shadow-well">
                    <Icon className="h-5 w-5" aria-hidden />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline gap-2">
                      <span className="min-w-0 flex-1 truncate text-sm font-bold">{templateAreaLabel(a, locale)}</span>
                      <span className="shrink-0 text-xs tabular-nums text-mist">{count}</span>
                    </span>
                    <span className="mt-1 block text-xs leading-6 text-mist">{en ? AREA_HINT_EN[a] : AREA_HINT[a]}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {step === 1 && area && (
        <div className="flex flex-col gap-3">
          <p className="text-sm text-mist">
            {en
              ? `What do you want done automatically in ${templateAreaLabel(area, locale)}?`
              : `ماذا تريد أن يتم تلقائياً في ${templateAreaLabel(area, locale)}؟`}
          </p>
          <ul className="scrollbar-thin relative -mx-1 grid max-h-[24rem] grid-cols-[minmax(0,1fr)] gap-2 overflow-y-auto px-1 py-1 sm:grid-cols-2">
            {tasks.map(x => {
              const text = templateText(x, locale);
              return (
                <li key={x.id}>
                  <button
                    type="button"
                    aria-pressed={template?.id === x.id}
                    onClick={() => {
                      setTemplate(x);
                      setStep(2);
                    }}
                    className={cn(
                      'flex h-full w-full flex-col gap-1 rounded-2xl p-3 text-start transition-shadow focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent',
                      template?.id === x.id ? 'shadow-well' : 'shadow-raised-sm hover:shadow-raised',
                    )}
                  >
                    <span className="text-sm font-bold">{text.title}</span>
                    <span className="line-clamp-2 text-xs leading-6 text-mist">{text.prompt}</span>
                  </button>
                </li>
              );
            })}
          </ul>
          <NeuroButton onClick={() => setStep(0)} className="self-start">
            <ArrowRight className="h-4 w-4 ltr:rotate-180" />
            {t('مجال آخر', 'Another area')}
          </NeuroButton>
        </div>
      )}

      {step === 2 && template && (
        <div className="flex flex-col gap-5">
          <div className="rounded-2xl p-4 shadow-well">
            <p className="text-sm font-bold">{templateText(template, locale).title}</p>
            <p className="mt-1 text-xs leading-6 text-mist">
              {t('ينفّذها:', 'Done by:')}{' '}
              {template.agents
                .map(id => {
                  const agent = findAgent(id);
                  return agent ? (en ? agent.name_en : agent.name_ar) : id;
                })
                .join(en ? ', ' : '، ')}
            </p>
          </div>

          <Choice label={t('متى تبدأ؟', 'When does it start?')} value={trigger} options={triggerLabels(locale)} onChange={setTrigger} />
          <Choice label={t('كيف نبلغك بالنتيجة؟', 'How should we tell you the result?')} value={notify} options={notifyLabels(locale)} onChange={setNotify} />
          <Choice
            label={t('ما المبلغ الذي يحتاج موافقتك؟', 'Which amounts need your approval?')}
            value={String(threshold)}
            options={Object.fromEntries(
              THRESHOLDS.map(v => [
                String(v),
                v === 0
                  ? t('بدون سقف', 'No limit')
                  : en
                    ? `Over AED ${v.toLocaleString('en-US')}`
                    : `أكثر من ${v.toLocaleString('en-US')} درهم`,
              ]),
            )}
            onChange={v => setThreshold(Number(v))}
          />

          <div className="flex flex-wrap gap-3">
            <NeuroButton onClick={() => setStep(1)}>
              <ArrowRight className="h-4 w-4 ltr:rotate-180" />
              {t('رجوع', 'Back')}
            </NeuroButton>
            <NeuroButton
              tone="primary"
              className="ms-auto"
              onClick={() => {
                onApply({ template, setup: { trigger, notify }, threshold });
                setStep(0);
                setArea(null);
                setTemplate(null);
              }}
            >
              <Check className="h-4 w-4" />
              {t('جهّز الأتمتة', 'Set up the automation')}
            </NeuroButton>
          </div>
        </div>
      )}
    </NeuroCard>
  );
}

function Choice<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: Record<T, string>;
  onChange: (value: T) => void;
}) {
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-2 text-sm font-semibold">{label}</legend>
      <div className="flex flex-wrap gap-2">
        {(Object.keys(options) as T[]).map(key => (
          <NeuroButton key={key} active={value === key} aria-pressed={value === key} onClick={() => onChange(key)} className="min-h-9 px-3 py-1.5 text-xs">
            {options[key]}
          </NeuroButton>
        ))}
      </div>
    </fieldset>
  );
}
