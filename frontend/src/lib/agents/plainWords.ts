import type { StageKey, WorkflowDag } from '../../types/automation';

/**
 * Everyday wording for a UAE business owner. The server keeps its technical stage names;
 * the pages show these instead.
 */

export type TriggerChoice = 'message' | 'upload' | 'daily' | 'weekly' | 'monthly';
export type NotifyChoice = 'whatsapp' | 'email' | 'both';

export interface WorkflowSetup {
  trigger: TriggerChoice;
  notify: NotifyChoice;
}

export const DEFAULT_SETUP: WorkflowSetup = { trigger: 'upload', notify: 'whatsapp' };

export const TRIGGER_LABELS: Record<TriggerChoice, string> = {
  message: 'عند وصول رسالة جديدة',
  upload: 'عند رفع ملف',
  daily: 'كل يوم صباحاً',
  weekly: 'كل أسبوع (الأحد)',
  monthly: 'أول كل شهر',
};

export const NOTIFY_LABELS: Record<NotifyChoice, string> = {
  whatsapp: 'واتساب',
  email: 'البريد',
  both: 'واتساب والبريد',
};

export const STAGE_TITLES: Record<StageKey, string> = {
  trigger: 'متى يبدأ',
  privacy_guard: 'حماية بياناتك',
  agent_core: 'من ينفّذ العمل',
  decision_gate: 'موافقتك',
  system_sync: 'الحفظ في أنظمتك',
  notification: 'إبلاغك بالنتيجة',
};

export const TRIGGER_LABELS_EN: Record<TriggerChoice, string> = {
  message: 'When a new message arrives',
  upload: 'When a file is uploaded',
  daily: 'Every morning',
  weekly: 'Every week (Sunday)',
  monthly: 'On the 1st of every month',
};

export const NOTIFY_LABELS_EN: Record<NotifyChoice, string> = {
  whatsapp: 'WhatsApp',
  email: 'Email',
  both: 'WhatsApp and email',
};

export const STAGE_TITLES_EN: Record<StageKey, string> = {
  trigger: 'When it starts',
  privacy_guard: 'Protecting your data',
  agent_core: 'Who does the work',
  decision_gate: 'Your approval',
  system_sync: 'Saving to your systems',
  notification: 'Telling you the result',
};

/** The label maps in the page's language. */
export const triggerLabels = (locale: string): Record<TriggerChoice, string> => (locale === 'en' ? TRIGGER_LABELS_EN : TRIGGER_LABELS);
export const notifyLabels = (locale: string): Record<NotifyChoice, string> => (locale === 'en' ? NOTIFY_LABELS_EN : NOTIFY_LABELS);
export const stageTitles = (locale: string): Record<StageKey, string> => (locale === 'en' ? STAGE_TITLES_EN : STAGE_TITLES);

const aed = (value: number) => value.toLocaleString('en-US');

/** One plain sentence for what a stage does, with this workflow's own numbers. */
export function stageSentence(key: StageKey, dag: WorkflowDag, setup: WorkflowSetup = DEFAULT_SETUP, locale = 'ar'): string {
  if (locale === 'en') return stageSentenceEn(key, dag, setup);
  switch (key) {
    case 'trigger':
      return `يبدأ ${TRIGGER_LABELS[setup.trigger]}.`;
    case 'privacy_guard':
      return 'تُخفى أرقام الهوية الإماراتية والآيبان قبل أي معالجة، كما يطلب قانون حماية البيانات الشخصية.';
    case 'agent_core':
      return dag.agents.length === 1
        ? `ينفّذه ${dag.agents[0].name_ar}.`
        : `ينفّذه ${dag.agents.length} وكلاء: ${dag.agents.map(a => a.name_ar).join('، ')}.`;
    case 'decision_gate':
      return dag.threshold_aed === 0
        ? 'بدون سقف للمبلغ: كل شيء يمضي تلقائياً دون انتظار موافقة.'
        : `ما لا يتجاوز ${aed(dag.threshold_aed)} درهم يمضي تلقائياً، وما يتجاوزه ينتظر موافقتك على واتساب.`;
    case 'system_sync':
      return 'تُحفظ النتيجة في أنظمتك: دفتر الأستاذ أو الأرشيف أو لوحة المتابعة.';
    case 'notification':
      return `تصلك النتيجة على ${NOTIFY_LABELS[setup.notify]}.`;
  }
}

function stageSentenceEn(key: StageKey, dag: WorkflowDag, setup: WorkflowSetup): string {
  switch (key) {
    case 'trigger': {
      const when = TRIGGER_LABELS_EN[setup.trigger];
      return `Starts ${when.charAt(0).toLowerCase()}${when.slice(1)}.`;
    }
    case 'privacy_guard':
      return 'Emirates ID and IBAN numbers are masked before any processing, as the personal data protection law requires.';
    case 'agent_core':
      return dag.agents.length === 1
        ? `Done by ${dag.agents[0].name_en}.`
        : `Done by ${dag.agents.length} agents: ${dag.agents.map(a => a.name_en).join(', ')}.`;
    case 'decision_gate':
      return dag.threshold_aed === 0
        ? 'No amount limit: everything goes ahead automatically without waiting for approval.'
        : `Up to AED ${aed(dag.threshold_aed)} goes ahead automatically; anything above waits for your approval on WhatsApp.`;
    case 'system_sync':
      return 'The result is saved to your systems: the general ledger, the archive or the dashboard.';
    case 'notification':
      return `You get the result on ${NOTIFY_LABELS_EN[setup.notify]}.`;
  }
}

/** The whole workflow as a short story, one sentence per stage that is kept. */
export function workflowStory(dag: WorkflowDag, setup: WorkflowSetup = DEFAULT_SETUP, locale = 'ar'): string[] {
  return dag.stages.map(stage => stageSentence(stage.key, dag, setup, locale));
}

const ARABIC = /[؀-ۿ]/;

/** What an agent does, in a few words taken from its own keywords. */
export function agentRole(keywords: string[], locale = 'ar'): string {
  if (locale === 'en') {
    const english = keywords.filter(k => !ARABIC.test(k));
    return `Handles ${(english.length ? english : keywords).slice(0, 3).join(', ')}`;
  }
  const arabic = keywords.filter(k => ARABIC.test(k));
  const words = (arabic.length ? arabic : keywords).slice(0, 3);
  return `يتولى ${words.join('، ')}`;
}
