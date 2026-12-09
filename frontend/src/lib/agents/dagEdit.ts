import { normalize } from '@/lib/agents/semanticRouter';
import type { StageKey, WorkflowDag } from '@/types/automation';

/** Why a step cannot be taken out of this automation. */
export type LockReason = 'start' | 'work' | 'privacy' | 'money' | 'legal' | 'commitment' | 'people' | 'publish';

export const LOCK_REASON_AR: Record<LockReason, string> = {
  start: 'كل أتمتة تحتاج لحظة بداية.',
  work: 'هنا يعمل الوكلاء، ولا أتمتة بدونهم.',
  privacy: 'قانون حماية البيانات الشخصية يوجب إخفاء الهوية والآيبان قبل أي معالجة.',
  money: 'الأتمتة تحرّك أموالاً، فلا بد من موافقتك على ما يتجاوز الحد.',
  legal: 'طلب قانوني: لا يصدر شيء دون موافقتك.',
  commitment: 'الأتمتة تُلزم منشأتك بعقد أو التزام، فلا بد من موافقتك.',
  people: 'قرار يمس موظفاً (تعيين أو إنهاء خدمة أو جزاء)، فلا بد من موافقتك.',
  publish: 'الأتمتة تنشر أو ترسل باسم منشأتك للعامة أو للعملاء، فلا بد من موافقتك.',
};

export const LOCK_REASON_EN: Record<LockReason, string> = {
  start: 'Every automation needs a starting point.',
  work: 'This is where the agents work; there is no automation without them.',
  privacy: 'The personal data protection law requires masking ID and IBAN numbers before any processing.',
  money: 'This automation moves money, so anything over the limit needs your approval.',
  legal: 'Legal request: nothing goes out without your approval.',
  commitment: 'This automation commits your business to a contract or obligation, so it needs your approval.',
  people: 'A decision about an employee (hiring, ending service or a penalty) needs your approval.',
  publish: "This automation publishes or sends in your business's name to the public or to customers, so it needs your approval.",
};

/** Why a step is locked, in the page's language. */
export function lockReasonText(reason: LockReason, locale: string): string {
  return locale === 'en' ? LOCK_REASON_EN[reason] : LOCK_REASON_AR[reason];
}

/** Steps every automation keeps. */
export const ALWAYS_LOCKED: readonly StageKey[] = ['trigger', 'privacy_guard', 'agent_core'];

// Words that mean the automation acts, not just reads and reports. Compared after normalize().
const APPROVAL_TRIGGERS: [LockReason, string[]][] = [
  ['legal', ['طعن', 'تمييز', 'نقض', 'تنفيذ حكم', 'تنفيذ الاحكام', 'افلاس', 'اعاده هيكله', 'شيك مرتجع', 'قضايا الشيكات', 'الاحكام', 'تنفيذ الحكم', 'ملف تنفيذ']],
  ['money', [
    'دفع', 'سداد', 'تسديد', 'تحويل', 'رواتب', 'راتب', 'فاتوره', 'فواتير', 'شراء', 'مشتريات', 'صرف', 'مصروفات', 'عهده',
    'استرداد', 'تحصيل', 'عرض سعر', 'عروض اسعار', 'ذمم دائنه', 'دفتر الاستاذ', 'ترحيل', 'مطابقه ثلاثيه', 'اشعارات دائنه',
    'اشعار دائن', 'مكافاه نهايه الخدمه', 'نهايه خدمه', 'نهايه الخدمه', 'تسويه رصيد', 'اقرار ضريبه', 'اقرار ضريبي', 'اقرارات', 'جمارك', 'جمركيه', 'زياده الايجار', 'مرابحه', 'قرض', 'قروض', 'سلسله الموافقات', 'موافقات', 'موافقه واعتماد',
    'payment', 'invoice', 'payroll', 'refund',
  ]],
  ['commitment', [
    'عقد', 'عقود', 'توقيع', 'تعاقد', 'اتفاقيه', 'مناقصه', 'وكاله', 'الكاتب العدل', 'كاتب العدل', 'المستفيد الحقيقي', 'نقل ملكيه', 'نقل الملكيه', 'مطالبه',
    'مطالبات', 'وساطه', 'تسويه وديه', 'اوامر البيع', 'امر بيع', 'دائره الاراضي', 'مورد جديد', 'تسجيل الموردين', 'مقاولات', 'contract',
  ]],
  ['people', ['تعيين', 'توظيف', 'انهاء خدمه', 'انهاء الخدمه', 'مغادره موظف', 'فصل موظف', 'جزاء', 'انذار', 'اخلاء', 'عرض وظيفي', 'تاشيره', 'اقامات']],
  ['publish', ['نشر', 'حمله اعلانيه', 'الحمله الاعلانيه', 'اطلاق حمله', 'اعلان مدفوع', 'الاعلانات العقاريه', 'التواصل الاجتماعي', 'سوشيال', 'تواصل اجتماعي', 'انستغرام', 'اعلان عقاري', 'منشورات', 'اعلانات العقارات', 'نشر الاعلان', 'مراجعات جوجل', 'رسائل جماعيه', 'publish']],
];

/**
 * Which steps this automation must keep, and why. The start, the agents' work and the
 * privacy guard are always kept. Approval is kept only when the automation moves money,
 * commits the business, decides about people, publishes, or is legal. A report such as the
 * Nafis Emiratisation ratio only reads and reports, so its approval step can be removed.
 * Saving and notifying are always optional.
 */
export function stagePolicy(dag: WorkflowDag, prompt = dag.prompt_masked ?? ''): Partial<Record<StageKey, LockReason>> {
  const policy: Partial<Record<StageKey, LockReason>> = { trigger: 'start', privacy_guard: 'privacy', agent_core: 'work' };
  if (dag.legal_context) {
    policy.decision_gate = 'legal';
    return policy;
  }
  const text = normalize(prompt);
  for (const [reason, words] of APPROVAL_TRIGGERS) {
    if (words.some(word => text.includes(normalize(word)))) {
      policy.decision_gate = reason;
      break;
    }
  }
  return policy;
}

/**
 * The workflow as the user edited it: removed optional stages and agents are dropped, the
 * remaining stages are renumbered and chained in order. At least one agent always stays.
 */
export function editDag(
  dag: WorkflowDag,
  removedStages: readonly StageKey[],
  removedAgents: readonly string[],
  policy: Partial<Record<StageKey, LockReason>> = stagePolicy(dag),
): WorkflowDag {
  const stages = dag.stages
    .filter(stage => policy[stage.key] || !removedStages.includes(stage.key))
    .map((stage, index) => ({ ...stage, order: index + 1 }));
  const kept = dag.agents.filter(agent => !removedAgents.includes(agent.id));
  const agents = kept.length ? kept : dag.agents.slice(0, 1);
  const edges = stages.slice(1).map((stage, index) => [stages[index].key, stage.key] as [StageKey, StageKey]);
  return { ...dag, stages, agents, edges };
}
