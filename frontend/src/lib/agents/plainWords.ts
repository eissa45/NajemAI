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

const aed = (value: number) => value.toLocaleString('en-US');

/** One plain sentence for what a stage does, with this workflow's own numbers. */
export function stageSentence(key: StageKey, dag: WorkflowDag, setup: WorkflowSetup = DEFAULT_SETUP): string {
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

/** The whole workflow as a short story, one sentence per stage that is kept. */
export function workflowStory(dag: WorkflowDag, setup: WorkflowSetup = DEFAULT_SETUP): string[] {
  return dag.stages.map(stage => stageSentence(stage.key, dag, setup));
}

const ARABIC = /[؀-ۿ]/;

/** What an agent does, in a few words taken from its own keywords. */
export function agentRole(keywords: string[]): string {
  const arabic = keywords.filter(k => ARABIC.test(k));
  const words = (arabic.length ? arabic : keywords).slice(0, 3);
  return `يتولى ${words.join('، ')}`;
}
