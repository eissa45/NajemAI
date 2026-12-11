/**
 * Ready-made automations for the workflow builder.
 *
 * Two kinds:
 *  - scenarios: hand-written, multi-agent workflows people actually run
 *    (month-end close, debt to claim, new hire...). `agents` lists the agents
 *    the router must pick for the prompt; tests/najem.test.cjs checks it.
 *  - one per agent: built from each agent's own keywords, so every agent can be
 *    started in one click.
 *
 * Every template also has an `area`: the part of the business it serves, in the
 * words a UAE business owner uses (marketing, real estate, HR, email...).
 *
 * Prompts reach agents through keyword matching (semanticRouter.normalize), so
 * a keyword must appear exactly: «تدفق نقدي», not «التدفق النقدي».
 */
import { AGENTS_CATALOG } from './catalog';
import type { CompanyId } from '../../types/automation';

export type TemplateGroup = CompanyId | 'cross';

export type TemplateArea = 'marketing' | 'real_estate' | 'legal' | 'hr' | 'finance' | 'email' | 'operations';

/** The areas in the order the gallery shows them. */
export const TEMPLATE_AREAS: TemplateArea[] = ['marketing', 'real_estate', 'legal', 'hr', 'finance', 'email', 'operations'];

export const TEMPLATE_AREA_LABELS: Record<TemplateArea, string> = {
  marketing: 'الإعلانات والتسويق',
  real_estate: 'العقارات وإدارتها',
  legal: 'القانونية ومراجعة العقود',
  hr: 'الموارد البشرية',
  finance: 'المالية والمحاسبة',
  email: 'تنظيم البريد',
  operations: 'العمليات',
};

export const TEMPLATE_AREA_LABELS_EN: Record<TemplateArea, string> = {
  marketing: 'Ads and marketing',
  real_estate: 'Real estate and property',
  legal: 'Legal and contract review',
  hr: 'HR',
  finance: 'Finance and accounting',
  email: 'Email',
  operations: 'Operations',
};

/** The area's name in the page's language. */
export function templateAreaLabel(area: TemplateArea, locale: string): string {
  return locale === 'en' ? TEMPLATE_AREA_LABELS_EN[area] : TEMPLATE_AREA_LABELS[area];
}

export type AutomationTemplate = {
  id: string;
  /** Arabic title. */
  title: string;
  /**
   * Arabic prompt. The router and the server receive this one in both languages: agents,
   * the legal context and the approval policy are matched on its Arabic keywords.
   */
  prompt: string;
  /** English title, shown on /en. */
  title_en: string;
  /** English wording of the prompt, shown on /en only; never sent to the router. */
  prompt_en: string;
  group: TemplateGroup;
  area: TemplateArea;
  agents: string[];
  kind: 'scenario' | 'agent';
};

type Scenario = [id: string, title: string, prompt: string, agents: string[]];

const FINANCE: Scenario[] = [
  ['fin-ap-cycle', 'دورة الذمم الدائنة كاملة', 'استلام فاتورة المورد وإجراء مطابقة ثلاثية مع أمر شراء وسند استلام ثم جدولة دفعات السداد', ['FIN-001', 'FIN-007', 'FIN-042', 'FIN-024']],
  ['fin-vat-return', 'إقرار ضريبة القيمة المضافة الربعي', 'تجميع فواتير الربع ومطابقة الرقم الضريبي للموردين وإعداد إقرار ضريبي لضريبة القيمة المضافة', ['FIN-001', 'FIN-004', 'FIN-002']],
  ['fin-month-end', 'إقفال نهاية الشهر', 'إقفال شهري يشمل تسوية بنكية لكل كشف حساب وترحيل القيود إلى دفتر الأستاذ ومراجعة قائمة الإقفال', ['FIN-010', 'FIN-008', 'FIN-009', 'FIN-049']],
  ['fin-cash-forecast', 'توقعات النقد الأسبوعية', 'توقع تدفق نقدي للأسابيع القادمة ومراقبة السيولة في الخزينة وإرسال تقرير أسبوعي إلى المدير المالي', ['FIN-011', 'FIN-021', 'OPS-043', 'FIN-050']],
  ['fin-payroll', 'رواتب الشهر وحماية الأجور', 'تشغيل رواتب الموظفين وتحويلها عبر حماية الأجور مع خصم الإجازة غير المدفوعة وحساب نهاية الخدمة للمغادرين', ['FIN-013', 'OPS-021', 'FIN-014']],
  ['fin-duplicates', 'كشف الدفع المكرر والاحتيال', 'فحص كل دفع مكرر أو فاتورة مكررة وتحليل أنماط احتيال قبل الصرف', ['FIN-025', 'FIN-001', 'FIN-026']],
  ['fin-corporate-tax', 'احتساب ضريبة الشركات', 'حساب ضريبة الشركات للسنة مع مراجعة أسعار التحويل والمعاملات بين الشركات', ['FIN-003', 'FIN-029', 'FIN-019']],
  ['fin-statements', 'القوائم المالية السنوية', 'إعداد قوائم مالية وميزانية عمومية وفق المعايير الدولية وتجهيز ملف مدقق خارجي', ['FIN-018', 'FIN-017', 'FIN-039']],
  ['fin-collections', 'تحصيل الذمم المتأخرة', 'متابعة ذمم مدينة متأخرة وتحصيل المبالغ مع مراجعة حد ائتماني لكل عميل وتصعيد واتساب للمتأخرين', ['FIN-006', 'FIN-022', 'OPS-005']],
  ['fin-fx', 'إعادة تقييم العملات', 'إعادة تقييم أرصدة عملات أجنبية حسب سعر الصرف في نهاية الشهر', ['FIN-020', 'FIN-010']],
  ['fin-depreciation', 'إهلاك الأصول الشهري', 'تحديث سجل أصول ثابتة واحتساب إهلاك شهري وترحيل القيد إلى دفتر الأستاذ', ['FIN-016', 'FIN-009']],
  ['fin-expenses', 'مطالبات المصروفات والعهدة', 'تدقيق مطالبة مصروف من الموظفين وتسوية عهدة نقدية وتوزيعها على مركز تكلفة', ['FIN-015', 'FIN-040', 'FIN-034']],
  ['fin-budget', 'انحرافات الموازنة والربحية', 'مقارنة الموازنة بالفعلي وشرح كل انحراف وتحليل هامش الربح لكل خط منتجات في تقرير إداري', ['FIN-012', 'FIN-036', 'FIN-035']],
  ['fin-islamic', 'تمويل مرابحة وتعهدات القرض', 'هيكلة تمويل مرابحة أو إجارة ومراقبة تعهدات القرض كل ربع', ['FIN-044', 'FIN-046']],
  ['fin-einvoicing', 'جاهزية الفوترة الإلكترونية', 'تجهيز الفوترة الإلكترونية وإصدار إشعار دائن للفواتير المعدلة ومزامنة نظام erp', ['FIN-030', 'FIN-041', 'FIN-048']],
  ['fin-revenue-lease', 'الإيراد وعقود الإيجار', 'تطبيق الاعتراف بالإيراد على العقود الجديدة ومحاسبة الإيجار وفق ifrs 16', ['FIN-031', 'FIN-032', 'FIN-017']],
  ['fin-inventory-cost', 'تكلفة المخزون المستورد', 'احتساب تكلفة المخزون للشحنات المستوردة مع تسوية رسوم جمركية والضريبة الانتقائية', ['FIN-033', 'FIN-028', 'FIN-027']],
  ['fin-valuation-grant', 'تقييم الشركة والمنح', 'إعداد تقييم الشركة لجولة تمويل ومحاسبة منحة دعم حكومي', ['FIN-045', 'FIN-047']],
  ['fin-internal-audit', 'تجهيز التدقيق الداخلي', 'سحب عينة من القيود لتدقيق داخلي ومراجعة سجل التدقيق وأرصدة المحتجزات', ['FIN-038', 'FIN-037', 'FIN-043']],
  ['fin-vendor-master', 'تحديث بيانات الموردين', 'تحديث بيانات المورد والتحقق من الآيبان قبل أي دفعات', ['FIN-023', 'FIN-024']],
  ['fin-cfo-brief', 'إحاطة المدير المالي اليومية', 'إحاطة صباحية إلى المدير المالي تتضمن سيولة اليوم ومؤشرات الأداء على لوحة المتابعة', ['FIN-050', 'FIN-021', 'OPS-044', 'OPS-007']],
];

const LEGAL: Scenario[] = [
  ['lgl-supply-claim', 'عقد توريد إلى صحيفة دعوى', 'أريد تدقيق عقد توريد تجاري وتجهيز صحيفة دعوى ثم قيد الدعوى', ['LGL-002', 'LGL-003', 'LGL-005']],
  ['lgl-commercial-review', 'مراجعة عقد تجاري', 'مراجعة عقد تجاري جديد واستخراج التزامات تعاقدية وغرامة تأخير وتقدير مخاطر قانونية', ['LGL-001', 'LGL-048', 'LGL-013']],
  ['lgl-appeal', 'الطعن على حكم ابتدائي', 'دراسة الحكم وإعداد صحيفة استئناف مع مذكرة دفاع ومراجعة سوابق الأحكام', ['LGL-008', 'LGL-007', 'LGL-020']],
  ['lgl-cassation', 'الطعن بالتمييز', 'مراجعة أسباب الطعن بالتمييز أو النقض وتحديد موعد الجلسة', ['LGL-009', 'LGL-044']],
  ['lgl-enforcement', 'تنفيذ حكم وتحصيل دين', 'فتح ملف تنفيذ الحكم الصادر وتتبع تحصيل دين عبر أمر أداء', ['LGL-010', 'LGL-016']],
  ['lgl-arbitration', 'إدارة قضية تحكيم', 'إدارة قضية تحكيم تجاري وتجهيز حافظة مستندات بالأدلة ومحاولة وساطة قبل الجلسة', ['LGL-011', 'LGL-006', 'LGL-012', 'LGL-044']],
  ['lgl-labour', 'شكوى عمالية', 'الرد على شكوى عمالية في mohre ومراجعة عقد عمل الموظف وحساب نهاية الخدمة', ['LGL-014', 'LGL-034', 'FIN-014']],
  ['lgl-rent', 'نزاع إيجاري', 'تجهيز ملف نزاع إيجاري أمام مركز فض المنازعات الإيجارية مع إنذار عدلي للمستأجر', ['LGL-015', 'LGL-045']],
  ['lgl-cheque', 'قضية شيك مرتجع', 'متابعة قضية شيك مرتجع وقيد الدعوى ثم تنفيذ الحكم', ['LGL-017', 'LGL-005', 'LGL-010']],
  ['lgl-formation', 'تأسيس شركة جديدة', 'تأسيس شركة ذات مسؤولية محدودة وإصدار رخصة تجارية وصياغة اتفاقية مساهمين وإقرار المستفيد الحقيقي', ['LGL-024', 'LGL-025', 'LGL-032']],
  ['lgl-due-diligence', 'فحص نافي للجهالة', 'فحص نافي للجهالة قبل استحواذ أو اندماج مع تقييم الشركة المستهدفة وفحص قوائم العقوبات', ['LGL-026', 'FIN-045', 'LGL-028']],
  ['lgl-kyc-aml', 'اعرف عميلك ومكافحة غسل الأموال', 'فحص اعرف عميلك والتحقق من الهوية لكل عميل جديد ومطابقته مع قوائم العقوبات ومؤشرات غسل الأموال', ['LGL-029', 'OPS-039', 'LGL-028', 'LGL-027']],
  ['lgl-pdpl', 'امتثال حماية البيانات', 'مراجعة معالجة البيانات الشخصية وفق قانون حماية البيانات وكتابة سياسة الامتثال', ['LGL-030', 'LGL-046']],
  ['lgl-regulatory', 'رصد التغييرات التنظيمية', 'رصد كل تعديل تنظيمي ولائحة تنفيذية جديدة وكل مرسوم بقانون وتحديث سجل التشريعات', ['LGL-031', 'LGL-019']],
  ['lgl-ip', 'حماية العلامة التجارية', 'تسجيل علامة تجارية وحماية حقوق ملكية فكرية وصياغة اتفاقية سرية مع الموزعين', ['LGL-033', 'LGL-035']],
  ['lgl-poa', 'وكالة لدى الكاتب العدل', 'صياغة وكالة قانونية وتوكيل خاص وتجهيز توثيق لدى كاتب العدل مع ترجمة قانونية', ['LGL-021', 'LGL-022', 'LGL-043']],
  ['lgl-property', 'نقل ملكية ومطالبة مقاول', 'إجراءات نقل ملكية عقار تجاري ومراجعة مطالبة مقاول عن أعمال مقاولات متأخرة', ['LGL-036', 'LGL-037']],
  ['lgl-insurance', 'مطالبة تأمين وشكوى مستهلك', 'تجهيز مطالبة تأمين عن ضرر في البضاعة والرد على شكوى حماية المستهلك', ['LGL-038', 'LGL-039']],
  ['lgl-tender', 'دخول مناقصة حكومية', 'مراجعة شروط مناقصة حكومية وإعداد رد على مناقصة مع عرض سعر', ['LGL-040', 'OPS-036', 'OPS-038']],
  ['lgl-difc', 'قضية في مركز دبي المالي', 'تجهيز قضية في مركز دبي المالي difc مع ترجمة قانونية للمستندات', ['LGL-041', 'LGL-043']],
  ['lgl-adgm', 'نزاع في سوق أبوظبي العالمي', 'متابعة نزاع في سوق أبوظبي العالمي adgm', ['LGL-042', 'LGL-013']],
  ['lgl-restructuring', 'إعادة هيكلة متعثرة', 'دراسة خيار إعادة هيكلة أو إفلاس ومراجعة تعهدات القرض مع الدائنين', ['LGL-018', 'FIN-046']],
  ['lgl-board', 'اجتماع مجلس الإدارة', 'تجهيز اجتماع مجلس الإدارة ومراجعة الحوكمة وكتابة محضر اجتماع', ['LGL-023', 'OPS-023']],
  ['lgl-whistleblowing', 'معالجة بلاغ مخالفة', 'استلام بلاغ مخالفة سري وتقييم مخاطر الاحتيال وإحاطة المستشار القانوني', ['LGL-047', 'FIN-026', 'LGL-050']],
  ['lgl-litigation', 'خطة التقاضي', 'وضع خطة الدفاع واستراتيجية التقاضي في نزاع محتمل', ['LGL-004', 'LGL-013']],
  ['lgl-sovereign', 'تحليل مستند سري مع ذاكرة المنشأة', 'تحليل مستند قانوني سري بالاستناد إلى ذاكرة المنشأة، بعد إخفاء رقم الهوية والآيبان', ['LGL-049']],
];

const OPERATIONS: Scenario[] = [
  ['ops-invoice-intake', 'استقبال الفواتير من البريد', 'استقبال الفواتير من بريد إلكتروني واستخراج النص بتقنية ocr مع إخفاء البيانات الحساسة', ['OPS-024', 'OPS-002', 'OPS-003', 'FIN-001']],
  ['ops-procurement', 'من طلب الشراء إلى المستودع', 'طلب شراء جديد يمر على سلسلة موافقة ثم استلام البضاعة في المستودع', ['OPS-008', 'OPS-047', 'OPS-011']],
  ['ops-replenish', 'إعادة تعبئة المخزون', 'تنبيه عند نفاد المخزون وإنشاء إعادة الطلب للمورد وإصدار أمر شراء', ['OPS-010', 'FIN-042']],
  ['ops-shipments', 'تتبع الشحنات والتأخير', 'تتبع الشحن لكل شحنة وإرسال تصعيد واتساب عند التأخير', ['OPS-012', 'OPS-005']],
  ['ops-fleet', 'صيانة الأسطول', 'جدولة صيانة الأسطول وفحص المركبات وفق السلامة المهنية', ['OPS-013', 'OPS-034']],
  ['ops-facility', 'بلاغات صيانة المرافق', 'توزيع كل بلاغ صيانة على الفني ومتابعة مستوى الخدمة sla', ['OPS-014', 'OPS-016']],
  ['ops-tickets', 'فرز تذاكر العملاء', 'فرز كل تذكرة أو شكوى عميل حسب الأولوية ونشرها في سلاك', ['OPS-017', 'OPS-006']],
  ['ops-new-hire', 'تعيين موظف جديد', 'تعيين موظف جديد وإصدار تأشيرة وإقامة وتحديث نسب توطين ونافس وخطة تدريب', ['OPS-018', 'OPS-019', 'OPS-020', 'OPS-022']],
  ['ops-meetings', 'المحاضر والمواعيد', 'تسجيل محضر اجتماع وحجز موعد المتابعة في التقويم وإرسال إشعار للمشاركين', ['OPS-023', 'OPS-025', 'OPS-048']],
  ['ops-data-quality', 'جودة البيانات', 'تدقيق إدخال البيانات وحذف بيانات مكررة قبل تكامل الأنظمة', ['OPS-026', 'OPS-027', 'OPS-028']],
  ['ops-incident', 'الاستجابة للأعطال', 'عند انخفاض توفر النظام أو حالة الخدمة يُفتح حادث ويُبلّغ الفريق عبر سلاك', ['OPS-029', 'OPS-030', 'OPS-006']],
  ['ops-access', 'مراجعة الصلاحيات والأجهزة', 'مراجعة صلاحيات المستخدمين الربعية وجرد أجهزة الموظفين', ['OPS-031', 'OPS-032']],
  ['ops-quality', 'فحص الجودة والسلامة', 'فحص الجودة في خط الإنتاج وتسجيل ملاحظات السلامة المهنية', ['OPS-033', 'OPS-034']],
  ['ops-esg', 'تقرير الاستدامة', 'جمع بيانات انبعاثات المرافق وإعداد تقرير استدامة esg', ['OPS-035']],
  ['ops-quote-to-order', 'من عرض السعر إلى أمر البيع', 'إعداد عرض سعر للعميل ثم تحويله إلى أمر بيع وتسجيل عميل جديد', ['OPS-038', 'OPS-037', 'OPS-039']],
  ['ops-renewals', 'تجديد العقود قبل انتهائها', 'تنبيه قبل انتهاء العقد بستين يوماً وبدء تجديد العقد وحفظ النسخة في الأرشيف', ['OPS-040', 'OPS-041']],
  ['ops-kpi', 'لوحة مؤشرات الأداء', 'بناء لوحة مؤشرات الأداء kpi وإرسال تقرير دوري للإدارة', ['OPS-044', 'OPS-043']],
  ['ops-process-mining', 'اكتشاف الاختناقات', 'تحليل العمليات لاكتشاف كل اختناق في دورة الطلب', ['OPS-045']],
  ['ops-sandbox', 'تجربة قبل الإطلاق', 'تشغيل الأتمتة في بيئة اختبار قبل الإطلاق ثم طلب اعتماد', ['OPS-046', 'OPS-047']],
  ['ops-webhook', 'مشغّل رفع الملفات', 'عند رفع ملف أو وصول webhook يمر الطلب على بوابة القرار ويحدّث لوحة المتابعة', ['OPS-001', 'OPS-004', 'OPS-007']],
  ['ops-project', 'متابعة تنفيذ المشاريع', 'متابعة خطة المشروع وتنفيذ المشروع ومعالجة محتجزات المقاول', ['OPS-015', 'FIN-043']],
  ['ops-leave', 'الحضور والإجازات', 'تسجيل حضور الموظفين واعتماد إجازة سنوية', ['OPS-021', 'OPS-047']],
  ['ops-coo-brief', 'إحاطة الرئيس التنفيذي للعمليات', 'إحاطة أسبوعية إلى الرئيس التنفيذي للعمليات عن مستوى الخدمة وكل حادث', ['OPS-049', 'OPS-016', 'OPS-030']],
  ['ops-translation', 'ترجمة المراسلات وأرشفتها', 'ترجمة المراسلات الواردة وحفظ السجلات في الأرشيف', ['OPS-042', 'OPS-041']],
  ['ops-supplier-onboarding', 'تسجيل مورد جديد', 'تسجيل مورد جديد مع فحص قوائم العقوبات وتحديث بيانات المورد', ['OPS-009', 'LGL-028', 'FIN-023']],
  ['ops-rfp', 'الرد على المناقصات', 'إعداد رد على مناقصة وتجميع مرفقات العطاء', ['OPS-036']],
];

const CROSS: Scenario[] = [
  ['x-invoice-gate', 'فاتورة مع بوابة القرار', 'تدقيق فاتورة مورد مع ضريبة القيمة المضافة، وإن تجاوزت الحد يرسل تصعيد واتساب للإدارة', ['FIN-001', 'FIN-002', 'OPS-005']],
  ['x-supplier-breach', 'مورد أخلّ بالعقد', 'مورد أخلّ بعقد توريد: تجميع الأدلة وإرسال إنذار عدلي واحتساب غرامة تأخير', ['LGL-002', 'LGL-045', 'LGL-048']],
  ['x-employee-exit', 'مغادرة موظف', 'إنهاء خدمة موظف: حساب نهاية الخدمة وإلغاء الإقامة وسحب صلاحيات الأنظمة', ['FIN-014', 'OPS-019', 'OPS-031']],
  ['x-debt-to-court', 'من الدين المتأخر إلى الدعوى', 'ذمم مدينة لم تُسدَّد: تذكير، ثم أمر أداء عبر محامي تحصيل دين، ثم قيد الدعوى', ['FIN-006', 'LGL-016', 'LGL-005']],
  ['x-import', 'استيراد شحنة', 'شحنة مستوردة: تتبع الشحن وتسوية رسوم جمركية ثم استلام البضاعة في المستودع', ['OPS-012', 'FIN-028', 'OPS-011']],
  ['x-new-customer', 'عميل جديد بامتثال كامل', 'عميل جديد: اعرف عميلك ثم حد ائتماني ثم عقد تجاري موقّع', ['OPS-039', 'LGL-029', 'FIN-022', 'LGL-001']],
  ['x-contract-renewal', 'تجديد عقد تجاري', 'عقد تجاري قارب انتهاء العقد: مراجعة البنود ثم تجديد العقد بعد موافقة الإدارة', ['LGL-001', 'OPS-040', 'OPS-047']],
  ['x-sanctions-payment', 'دفعات دولية آمنة', 'قبل دفعات السداد للموردين الدوليين: فحص قوائم العقوبات والتحقق من الآيبان', ['FIN-024', 'LGL-028', 'FIN-023']],
  ['x-leadership-brief', 'إحاطة الإدارة العليا', 'إحاطة أسبوعية تجمع المدير المالي والمستشار القانوني والرئيس التنفيذي للعمليات', ['FIN-050', 'LGL-050', 'OPS-049']],
  ['x-construction', 'مشروع مقاولات', 'مشروع مقاولات: متابعة خطة المشروع ومحتجزات وضمان حسن التنفيذ ومطالبة مقاول', ['LGL-037', 'OPS-015', 'FIN-043']],
];

const MARKETING: Scenario[] = [
  ['mkt-ramadan', 'حملة رمضان الإعلانية', 'إطلاق حملة إعلانية لعروض موسمية في رمضان مع كتابة محتوى تسويقي بالعربية والإنجليزية ونشره على التواصل الاجتماعي', ['MKT-001', 'MKT-016', 'MKT-002', 'MKT-003']],
  ['mkt-national-day', 'عروض اليوم الوطني', 'تجهيز عروض موسمية في اليوم الوطني ومراجعة تصريح المعلن قبل جدول النشر', ['MKT-016', 'MKT-006', 'MKT-004']],
  ['mkt-paid-ads', 'تقرير الإعلانات المدفوعة', 'تحليل أداء إعلانات مدفوعة على google ads وحساب عائد الإعلان وتكلفة النقرة وإرسال تقرير تسويق أسبوعي', ['MKT-005', 'MKT-019']],
  ['mkt-leads', 'من العميل المحتمل إلى عرض السعر', 'متابعة عملاء محتملين من الإعلانات وتقييم العملاء حسب جاهزية الشراء ثم إعداد عرض سعر', ['MKT-011', 'MKT-012', 'OPS-038']],
  ['mkt-influencers', 'حملة مع المؤثرين', 'التعاقد مع مؤثرين لحملة إعلانية وصياغة اتفاقية سرية والحصول على تصريح المعلن من مجلس الإمارات للإعلام', ['MKT-007', 'MKT-006', 'LGL-035']],
  ['mkt-newsletter', 'النشرة البريدية الشهرية', 'إعداد نشرة بريدية شهرية للعملاء مع محتوى تسويقي وقياس رحلة العميل', ['MKT-008', 'MKT-002', 'MKT-017']],
  ['mkt-reputation', 'سمعة العلامة ومراجعات جوجل', 'مراقبة السمعة ومراجعات جوجل والرد على تقييمات العملاء وتحويل كل شكوى عميل إلى فريق الخدمة', ['MKT-015', 'OPS-017']],
  ['mkt-seo', 'ظهور الموقع في البحث', 'تحسين ظهور الموقع في محركات البحث وتحليل المنافسين وكتابة محتوى تسويقي للصفحات', ['MKT-010', 'MKT-013', 'MKT-002']],
  ['mkt-gitex', 'المشاركة في معرض جيتكس', 'التحضير للمشاركة في معرض جيتكس مع موجز تصميم للجناح ومتابعة عملاء محتملين بعد الفعالية', ['MKT-014', 'MKT-009', 'MKT-011']],
  ['mkt-loyalty', 'برنامج ولاء العملاء', 'إطلاق برنامج ولاء بنقاط الولاء وحملة بريدية لإبلاغ العملاء', ['MKT-018', 'MKT-008']],
  ['mkt-cmo', 'إحاطة مدير التسويق', 'إحاطة أسبوعية إلى مدير التسويق تشمل تقرير الحملة وعائد الإعلان', ['MKT-020', 'MKT-019', 'MKT-005']],
  ['mkt-calendar', 'خطة محتوى الشهر', 'إعداد تقويم المحتوى للشهر وجدول النشر على انستغرام وتيك توك', ['MKT-004', 'MKT-003']],
  ['mkt-dsf', 'عروض مهرجان دبي للتسوق', 'خطة عروض مهرجان دبي للتسوق مع نص إعلاني وهوية بصرية للحملة', ['MKT-016', 'MKT-002', 'MKT-009']],
];

const REAL_ESTATE: Scenario[] = [
  ['re-new-lease', 'تأجير وحدة لمستأجر جديد', 'فحص المستأجر ثم تسجيل عقد الإيجار في إيجاري واستلام شيكات الإيجار', ['RE-012', 'RE-001', 'RE-003']],
  ['re-renewal', 'تجديد عقود المستأجرين', 'تنبيه قبل انتهاء العقد ثم تجديد الإيجار مع حساب زيادة الإيجار وفق مؤشر الإيجارات من ريرا', ['RE-004', 'RE-002']],
  ['re-arrears', 'تحصيل الإيجارات المتأخرة', 'متابعة إيجار متأخر وتحصيل الإيجار وإرسال إنذار عدلي ثم تجهيز ملف نزاع إيجاري', ['RE-003', 'LGL-045', 'LGL-015']],
  ['re-maintenance', 'طلبات صيانة المستأجرين', 'استقبال طلب صيانة من المستأجر وتوزيعه على الفني ومتابعة مستوى الخدمة', ['RE-006', 'OPS-016']],
  ['re-service-charge', 'رسوم الخدمة وجمعية الملاك', 'تدقيق رسوم الخدمة السنوية لجمعية الملاك وإعداد كشف المالك', ['RE-007', 'RE-017']],
  ['re-sale', 'بيع وحدة ونقل ملكيتها', 'إتمام بيع عقار مع عقد وساطة وتسجيل نقل ملكية لدى دائرة الأراضي وإصدار سند الملكية', ['RE-008', 'LGL-036', 'RE-015']],
  ['re-offplan', 'دفعات البيع على الخارطة', 'متابعة دفعات المشترين على الخارطة في حساب الضمان وإرسال إشعار قبل كل قسط', ['RE-009', 'OPS-048']],
  ['re-listing', 'تسويق وحدة شاغرة', 'نشر إعلان عقاري للوحدة الشاغرة وتنسيق معاينة للمهتمين', ['RE-011', 'RE-013']],
  ['re-owner-report', 'تقرير المالك الشهري', 'إعداد تقرير المالك الشهري مع عائد الإيجار ونسبة الإشغال وفواتير الكهرباء والماء', ['RE-017', 'RE-014', 'RE-016']],
  ['re-golden-visa', 'الإقامة الذهبية للمستثمر', 'تجهيز ملف الإقامة الذهبية لمستثمر عقاري مع تقييم عقاري للوحدة', ['RE-018', 'RE-010']],
  ['re-eviction', 'إخلاء لغرض البيع', 'إرسال إشعار إخلاء للمستأجر عبر الكاتب العدل قبل اثني عشر شهراً', ['RE-005', 'LGL-022']],
  ['re-portfolio', 'إحاطة المحفظة العقارية', 'إحاطة شهرية عن المحفظة العقارية تشمل نسبة الإشغال والوحدات الشاغرة', ['RE-020', 'RE-014']],
  ['re-tokenisation', 'ترميز عقار بالملكية الجزئية', 'دراسة ترميز العقار بالملكية الجزئية كأصول رقمية ومراجعة الورقة البيضاء قبل الطرح', ['RE-021', 'LGL-051', 'LGL-054']],
];

const LEGAL_MORE: Scenario[] = [
  ['lgl-adgm-digital-securities', 'أوراق مالية رقمية في سوق أبوظبي العالمي', 'هيكلة إصدار أوراق مالية رقمية عبر شركة ذات غرض خاص والتحقق من قاعدة السفر لدى مزود خدمات الأصول الافتراضية', ['LGL-052', 'LGL-053']],
  ['lgl-doc-review', 'مراجعة مستند قبل التوقيع', 'مراجعة مستند pdf قبل التوقيع: استخراج النص وتدقيق عقد تجاري وتحديد التزامات تعاقدية', ['OPS-002', 'LGL-001', 'LGL-048']],
  ['lgl-nda-review', 'مراجعة اتفاقية سرية', 'مراجعة اتفاقية سرية مع شريك جديد وترجمة قانونية للنسخة الإنجليزية', ['LGL-035', 'LGL-043']],
  ['lgl-lease-review', 'مراجعة عقد إيجار مكتب', 'مراجعة عقد إيجار لمكتب تجاري واحتساب محاسبة الإيجار وفق ifrs 16', ['RE-001', 'FIN-032']],
  ['lgl-file-case', 'رفع دعوى خطوة بخطوة', 'رفع دعوى تجارية: تجهيز صحيفة دعوى وحافظة مستندات ثم قيد الدعوى وتحديد موعد الجلسة', ['LGL-003', 'LGL-006', 'LGL-005', 'LGL-044']],
  ['lgl-compliance-calendar', 'تقويم الالتزامات التنظيمية', 'رصد كل تعديل تنظيمي وتحديث سياسة الامتثال وإقرارات المستفيد الحقيقي في موعدها', ['LGL-031', 'LGL-046', 'LGL-032']],
];

const HR: Scenario[] = [
  ['hr-contract', 'عقد عمل لموظف جديد', 'صياغة عقد عمل لموظف جديد وفق قانون العمل وإصدار تأشيرة وإقامة', ['LGL-034', 'OPS-018', 'OPS-019']],
  ['hr-gratuity', 'مكافأة نهاية الخدمة', 'حساب نهاية الخدمة لموظف مستقيل وتسوية رصيد إجازة', ['FIN-014', 'OPS-021']],
  ['hr-emiratisation', 'نسب التوطين ونافس', 'متابعة نسب التوطين في نافس كل ربع ورفع تقرير دوري للإدارة', ['OPS-020', 'OPS-043']],
  ['hr-training', 'خطة التدريب السنوية', 'إعداد خطة تدريب سنوية للموظفين وربطها بمؤشرات الأداء', ['OPS-022', 'OPS-044']],
  ['hr-visa-renewal', 'تجديد إقامات الموظفين', 'متابعة إقامة كل موظف قبل انتهائها وتجديد التأشيرة وإرسال إشعار للموظف', ['OPS-019', 'OPS-048']],
  ['hr-attendance-payroll', 'من الحضور إلى الرواتب', 'ربط الحضور بالرواتب وخصم الإجازة غير المدفوعة قبل التحويل عبر حماية الأجور', ['OPS-021', 'FIN-013']],
];

const EMAIL: Scenario[] = [
  ['mail-triage', 'فرز البريد الوارد يومياً', 'فرز البريد الإلكتروني الوارد حسب الأولوية وتحويل كل شكوى عميل إلى تذكرة وحجز موعد للمتابعة في التقويم', ['OPS-024', 'OPS-017', 'OPS-025']],
  ['mail-contracts', 'العقود الواردة بالبريد', 'استلام العقود عبر البريد الإلكتروني وحفظ السجلات في الأرشيف مع تنبيه قبل انتهاء العقد', ['OPS-024', 'OPS-041', 'OPS-040']],
  ['mail-translate', 'ترجمة الرسائل الواردة', 'ترجمة رسائل البريد الإلكتروني الواردة بالإنجليزية وتجهيز الرد بالعربية', ['OPS-024', 'OPS-042']],
  ['mail-leads', 'رسائل العملاء المحتملين', 'تحويل رسائل البريد الإلكتروني من عملاء محتملين إلى قائمة متابعة مع تقييم العملاء', ['OPS-024', 'MKT-011', 'MKT-012']],
  ['mail-cv', 'السير الذاتية في البريد', 'فرز السير الذاتية الواردة على البريد الإلكتروني للتعيين وحجز موعد مقابلة في التقويم', ['OPS-024', 'OPS-025', 'OPS-018']],
  ['mail-suppliers', 'مراسلات الموردين', 'فرز مراسلات الموردين في البريد الإلكتروني وربط كل رسالة بأوامر الشراء المفتوحة', ['OPS-024', 'FIN-042']],
  ['mail-digest', 'ملخص البريد الصباحي', 'ملخص يومي لأهم رسائل البريد الإلكتروني يصل في إشعار صباحي إلى المدير', ['OPS-024', 'OPS-048']],
  ['mail-legal-notices', 'الإنذارات الواردة بالبريد', 'رصد أي إنذار عدلي يصل على البريد الإلكتروني وتحديد موعد الجلسة', ['OPS-024', 'LGL-045', 'LGL-044']],
];

const FINANCE_MORE: Scenario[] = [
  ['fin-digital-assets', 'محاسبة الأصول الرقمية وضريبتها', 'إعداد قيود العملات المشفرة في دفتر الأستاذ وحساب ضريبة الأصول الافتراضية في نهاية السنة', ['FIN-051']],
  ['fin-digital-sukuk', 'المراجعة الشرعية للصكوك الرقمية', 'مراجعة التوافق الشرعي للرموز في إصدار صكوك رقمية', ['FIN-052']],
  ['fin-rent-income', 'إيراد الإيجارات الشهري', 'تحصيل الإيجار من كل مستأجر وترحيل الإيراد إلى دفتر الأستاذ', ['RE-003', 'FIN-009']],
  ['fin-marketing-budget', 'ميزانية التسويق والعائد', 'مقارنة الموازنة التسويقية بعائد الإعلان لكل حملة إعلانية', ['FIN-012', 'MKT-005', 'MKT-001']],
];

/** English title and prompt of each scenario, shown on /en. The Arabic prompt still drives routing. */
const SCENARIO_EN: Record<string, [title: string, prompt: string]> = {
  'fin-ap-cycle': ['Full accounts payable cycle', 'Receive the supplier invoice, run a three-way match against the purchase order and goods receipt, then schedule the payments'],
  'fin-vat-return': ['Quarterly VAT return', "Collect the quarter's invoices, check suppliers' TRNs and prepare the VAT return"],
  'fin-month-end': ['Month-end close', 'Monthly close with a bank reconciliation for every statement, journal posting to the general ledger and a review of the close checklist'],
  'fin-cash-forecast': ['Weekly cash forecast', 'Forecast cash flow for the coming weeks, watch treasury liquidity and send a weekly report to the CFO'],
  'fin-payroll': ['Monthly payroll and WPS', 'Run staff payroll and pay it through WPS, deduct unpaid leave and calculate end-of-service gratuity for leavers'],
  'fin-duplicates': ['Duplicate payment and fraud check', 'Check for any duplicate payment or duplicate invoice and look for fraud patterns before paying out'],
  'fin-corporate-tax': ['Corporate tax calculation', 'Calculate corporate tax for the year and review transfer pricing and intercompany transactions'],
  'fin-statements': ['Annual financial statements', 'Prepare IFRS financial statements and the balance sheet, and get the file ready for the external auditor'],
  'fin-collections': ['Overdue receivables collection', "Follow up overdue receivables, collect the amounts, review each customer's credit limit and escalate late payers on WhatsApp"],
  'fin-fx': ['Currency revaluation', 'Revalue foreign currency balances at the month-end exchange rate'],
  'fin-depreciation': ['Monthly asset depreciation', 'Update the fixed asset register, calculate monthly depreciation and post the entry to the general ledger'],
  'fin-expenses': ['Expense claims and petty cash', 'Audit staff expense claims, reconcile petty cash and allocate it to cost centres'],
  'fin-budget': ['Budget variances and profitability', 'Compare budget with actuals, explain each variance and analyse profit margin per product line in a management report'],
  'fin-islamic': ['Murabaha financing and loan covenants', 'Structure Murabaha or Ijara financing and monitor loan covenants every quarter'],
  'fin-einvoicing': ['E-invoicing readiness', 'Get ready for e-invoicing, issue credit notes for amended invoices and sync the ERP'],
  'fin-revenue-lease': ['Revenue and leases', 'Apply revenue recognition to new contracts and account for leases under IFRS 16'],
  'fin-inventory-cost': ['Imported inventory cost', 'Calculate inventory cost for imported shipments, settling customs duties and excise tax'],
  'fin-valuation-grant': ['Company valuation and grants', 'Prepare a company valuation for a funding round and account for a government grant'],
  'fin-internal-audit': ['Internal audit preparation', 'Sample journal entries for an internal audit and review the audit trail and retention balances'],
  'fin-vendor-master': ['Supplier data update', 'Update supplier details and verify the IBAN before any payment'],
  'fin-cfo-brief': ['Daily CFO briefing', "Morning briefing for the CFO with today's liquidity and the dashboard KPIs"],

  'lgl-supply-claim': ['Supply contract to statement of claim', 'Review a commercial supply contract and prepare a statement of claim, then file the claim'],
  'lgl-commercial-review': ['Commercial contract review', 'Review a new commercial contract, extract the obligations and late penalties, and assess the legal risk'],
  'lgl-appeal': ['Appeal a first-instance judgment', 'Study the judgment and prepare an appeal with a defence memo and a review of case law'],
  'lgl-cassation': ['Cassation appeal', 'Review the grounds for a cassation appeal and set the hearing date'],
  'lgl-enforcement': ['Judgment enforcement and debt recovery', 'Open an enforcement file for the judgment and track debt recovery through a payment order'],
  'lgl-arbitration': ['Arbitration case management', 'Manage a commercial arbitration case, prepare the evidence bundle and try mediation before the hearing'],
  'lgl-labour': ['Labour complaint', "Respond to a labour complaint at MOHRE, review the employee's contract and calculate end-of-service gratuity"],
  'lgl-rent': ['Rental dispute', 'Prepare a rental dispute file for the Rental Dispute Centre with a notarised notice to the tenant'],
  'lgl-cheque': ['Bounced cheque case', 'Follow a bounced cheque case, file the claim, then enforce the judgment'],
  'lgl-formation': ['New company formation', "Set up an LLC, issue the trade licence, draft a shareholders' agreement and file the UBO declaration"],
  'lgl-due-diligence': ['Due diligence', 'Due diligence before an acquisition or merger, with a valuation of the target and a sanctions list check'],
  'lgl-kyc-aml': ['KYC and anti-money laundering', 'Run KYC and identity checks on every new customer and match them against sanctions lists and money laundering red flags'],
  'lgl-pdpl': ['Data protection compliance', 'Review personal data processing under the data protection law and write the compliance policy'],
  'lgl-regulatory': ['Regulatory change watch', 'Track every regulatory change, new executive regulation and decree-law, and update the legislation register'],
  'lgl-ip': ['Trademark protection', 'Register a trademark, protect intellectual property rights and draft an NDA with distributors'],
  'lgl-poa': ['Power of attorney at the notary', 'Draft a general and a special power of attorney, prepare notarisation and a legal translation'],
  'lgl-property': ['Property transfer and contractor claim', 'Transfer ownership of a commercial property and review a contractor claim for delayed works'],
  'lgl-insurance': ['Insurance claim and consumer complaint', 'Prepare an insurance claim for damaged goods and respond to a consumer protection complaint'],
  'lgl-tender': ['Government tender bid', 'Review the terms of a government tender and prepare the tender response with a quotation'],
  'lgl-difc': ['DIFC case', 'Prepare a case in the DIFC with a legal translation of the documents'],
  'lgl-adgm': ['ADGM dispute', 'Follow a dispute in the ADGM'],
  'lgl-restructuring': ['Distressed restructuring', 'Weigh restructuring or bankruptcy and review loan covenants with the creditors'],
  'lgl-board': ['Board meeting', 'Prepare the board meeting, review governance and write the minutes'],
  'lgl-whistleblowing': ['Whistleblowing report', 'Receive a confidential whistleblowing report, assess the fraud risk and brief the general counsel'],
  'lgl-litigation': ['Litigation plan', 'Set the defence plan and litigation strategy for a possible dispute'],
  'lgl-sovereign': ['Analyse a confidential document with organisation memory', "Analyse a confidential legal document grounded in the organisation's memory, with Emirates ID and IBAN masked"],

  'ops-invoice-intake': ['Invoice intake from email', 'Receive invoices by email, extract the text with OCR and mask sensitive data'],
  'ops-procurement': ['From purchase request to warehouse', 'A new purchase request goes through the approval chain, then the goods are received at the warehouse'],
  'ops-replenish': ['Stock replenishment', 'Alert when stock runs out, create a reorder for the supplier and issue a purchase order'],
  'ops-shipments': ['Shipment tracking and delays', 'Track every shipment and escalate on WhatsApp when one is late'],
  'ops-fleet': ['Fleet maintenance', 'Schedule fleet maintenance and vehicle inspections in line with occupational safety'],
  'ops-facility': ['Facility maintenance requests', 'Assign each maintenance request to a technician and track the SLA'],
  'ops-tickets': ['Customer ticket triage', 'Sort every customer ticket or complaint by priority and post it to Slack'],
  'ops-new-hire': ['New hire', 'Hire a new employee, issue the visa and residency, update Emiratisation ratios in Nafis and set a training plan'],
  'ops-meetings': ['Minutes and appointments', 'Record the meeting minutes, book the follow-up in the calendar and notify the attendees'],
  'ops-data-quality': ['Data quality', 'Check data entry and remove duplicate records before systems integration'],
  'ops-incident': ['Incident response', 'When system uptime or service status drops, an incident is opened and the team is alerted on Slack'],
  'ops-access': ['Access and device review', 'Quarterly review of user permissions and an inventory of staff devices'],
  'ops-quality': ['Quality and safety inspection', 'Inspect quality on the production line and log occupational safety notes'],
  'ops-esg': ['Sustainability report', 'Collect facility emissions data and prepare an ESG report'],
  'ops-quote-to-order': ['From quotation to sales order', 'Prepare a quotation for the customer, turn it into a sales order and register the new customer'],
  'ops-renewals': ['Renew contracts before they expire', 'Alert sixty days before a contract expires, start the renewal and archive a copy'],
  'ops-kpi': ['KPI dashboard', 'Build a KPI dashboard and send a regular report to management'],
  'ops-process-mining': ['Find bottlenecks', 'Analyse processes to find every bottleneck in the order cycle'],
  'ops-sandbox': ['Test before launch', 'Run the automation in a test environment before launch, then ask for approval'],
  'ops-webhook': ['File upload trigger', 'When a file is uploaded or a webhook arrives, the request passes the decision gate and updates the dashboard'],
  'ops-project': ['Project delivery tracking', 'Track the project plan and delivery and handle contractor retentions'],
  'ops-leave': ['Attendance and leave', 'Record staff attendance and approve annual leave'],
  'ops-coo-brief': ['COO briefing', 'Weekly briefing for the COO on service levels and every incident'],
  'ops-translation': ['Translate and archive correspondence', 'Translate incoming correspondence and keep the records in the archive'],
  'ops-supplier-onboarding': ['New supplier registration', 'Register a new supplier with a sanctions list check and update the supplier details'],
  'ops-rfp': ['Tender responses', 'Prepare a tender response and gather the bid attachments'],

  'x-invoice-gate': ['Invoice with a decision gate', 'Audit a supplier invoice with VAT; if it is over the limit, escalate to management on WhatsApp'],
  'x-supplier-breach': ['Supplier breached the contract', 'A supplier breached a supply contract: gather the evidence, send a notarised notice and calculate the late penalty'],
  'x-employee-exit': ['Employee exit', "End an employee's service: calculate gratuity, cancel the residency and remove system access"],
  'x-debt-to-court': ['From overdue debt to a claim', 'Unpaid receivables: a reminder, then a payment order through a debt collection lawyer, then filing the case'],
  'x-import': ['Import a shipment', 'Imported shipment: track it, settle customs duties, then receive the goods at the warehouse'],
  'x-new-customer': ['New customer, fully compliant', 'New customer: KYC, then a credit limit, then a signed commercial contract'],
  'x-contract-renewal': ['Commercial contract renewal', 'A commercial contract is close to expiry: review the terms, then renew it after management approval'],
  'x-sanctions-payment': ['Safe international payments', 'Before paying international suppliers: check sanctions lists and verify the IBAN'],
  'x-leadership-brief': ['Senior management briefing', 'Weekly briefing that brings together the CFO, the general counsel and the COO'],
  'x-construction': ['Construction project', 'Construction project: track the project plan, retentions, the performance bond and the contractor claim'],

  'mkt-ramadan': ['Ramadan ad campaign', 'Launch an ad campaign for Ramadan seasonal offers, write the marketing content in Arabic and English and post it on social media'],
  'mkt-national-day': ['National Day offers', 'Prepare National Day seasonal offers and check the advertiser permit before the posting schedule'],
  'mkt-paid-ads': ['Paid ads report', 'Analyse paid ads performance on Google Ads, work out ROAS and cost per click and send a weekly marketing report'],
  'mkt-leads': ['From lead to quotation', 'Follow up leads from the ads, score them by purchase readiness, then prepare a quotation'],
  'mkt-influencers': ['Influencer campaign', 'Contract influencers for an ad campaign, draft an NDA and get the advertiser permit from the UAE Media Council'],
  'mkt-newsletter': ['Monthly newsletter', 'Prepare a monthly customer newsletter with marketing content and measure the customer journey'],
  'mkt-reputation': ['Brand reputation and Google reviews', 'Monitor reputation and Google reviews, reply to customer ratings and pass every complaint to the service team'],
  'mkt-seo': ['Search visibility', "Improve the website's visibility in search engines, analyse competitors and write marketing content for the pages"],
  'mkt-gitex': ['Exhibiting at GITEX', 'Prepare for GITEX with a stand design brief and follow up leads after the event'],
  'mkt-loyalty': ['Customer loyalty programme', 'Launch a points-based loyalty programme and an email campaign to tell customers'],
  'mkt-cmo': ['Marketing director briefing', 'Weekly briefing for the marketing director with the campaign report and ROAS'],
  'mkt-calendar': ['Monthly content plan', "Prepare the month's content calendar and posting schedule for Instagram and TikTok"],
  'mkt-dsf': ['Dubai Shopping Festival offers', 'Plan Dubai Shopping Festival offers with ad copy and a visual identity for the campaign'],

  're-new-lease': ['Lease a unit to a new tenant', 'Screen the tenant, register the lease in Ejari and collect the rent cheques'],
  're-renewal': ['Tenant lease renewals', 'Alert before the lease expires, then renew it with the rent increase worked out from the RERA rental index'],
  're-arrears': ['Collect overdue rent', 'Follow up overdue rent, collect it, send a notarised notice, then prepare a rental dispute file'],
  're-maintenance': ['Tenant maintenance requests', 'Receive a maintenance request from the tenant, assign it to a technician and track the service level'],
  're-service-charge': ['Service charges and owners association', 'Audit the annual service charges for the owners association and prepare the owner statement'],
  're-sale': ['Sell a unit and transfer ownership', 'Complete a property sale with a brokerage agreement, register the transfer at the Land Department and issue the title deed'],
  're-offplan': ['Off-plan payments', "Track off-plan buyers' payments into the escrow account and send a notice before each instalment"],
  're-listing': ['Market a vacant unit', 'Publish a property listing for the vacant unit and arrange viewings'],
  're-owner-report': ['Monthly owner report', 'Prepare the monthly owner report with rental yield, occupancy and electricity and water bills'],
  're-golden-visa': ['Investor golden visa', 'Prepare the golden visa file for a property investor with a valuation of the unit'],
  're-eviction': ['Eviction for sale', 'Send the tenant an eviction notice through the notary twelve months ahead'],
  're-portfolio': ['Property portfolio briefing', 'Monthly briefing on the property portfolio with occupancy and vacant units'],
  're-tokenisation': ['Tokenising a property for fractional ownership', 'Study tokenising a property for fractional ownership as digital assets, and review the whitepaper before the offering'],
  'lgl-adgm-digital-securities': ['Digital securities in ADGM', 'Structure a digital securities issue through a special purpose vehicle and check the Travel Rule with the virtual asset service provider'],
  'fin-digital-assets': ['Digital asset accounting and tax', 'Post the crypto entries to the general ledger and work out the virtual asset tax at year end'],
  'fin-digital-sukuk': ['Digital sukuk Sharia review', 'Review the Sharia compliance of tokens in a digital sukuk issue'],

  'lgl-doc-review': ['Review a document before signing', 'Review a PDF before signing: extract the text, check the commercial contract and list the obligations'],
  'lgl-nda-review': ['NDA review', 'Review an NDA with a new partner and get a legal translation of the English version'],
  'lgl-lease-review': ['Office lease review', 'Review a commercial office lease and work out the lease accounting under IFRS 16'],
  'lgl-file-case': ['File a lawsuit step by step', 'File a commercial lawsuit: prepare the statement of claim and evidence bundle, register the case and set the hearing date'],
  'lgl-compliance-calendar': ['Regulatory compliance calendar', 'Track every regulatory change and keep the compliance policy and UBO declarations up to date'],

  'hr-contract': ['Employment contract for a new hire', 'Draft an employment contract for a new hire under the labour law and issue the visa and residency'],
  'hr-gratuity': ['End-of-service gratuity', 'Calculate end-of-service gratuity for a resigning employee and settle the leave balance'],
  'hr-emiratisation': ['Emiratisation ratios and Nafis', 'Track Emiratisation ratios in Nafis every quarter and send a regular report to management'],
  'hr-training': ['Annual training plan', 'Prepare an annual staff training plan and link it to the KPIs'],
  'hr-visa-renewal': ['Staff residency renewals', "Track each employee's residency before it expires, renew the visa and notify the employee"],
  'hr-attendance-payroll': ['From attendance to payroll', 'Link attendance to payroll and deduct unpaid leave before paying through WPS'],

  'mail-triage': ['Daily inbox triage', 'Sort incoming email by priority, turn every customer complaint into a ticket and book a follow-up in the calendar'],
  'mail-contracts': ['Contracts arriving by email', 'Receive contracts by email, keep the records in the archive and alert before each contract expires'],
  'mail-translate': ['Translate incoming messages', 'Translate incoming English emails and draft the reply in Arabic'],
  'mail-leads': ['Emails from leads', 'Turn emails from leads into a follow-up list with lead scoring'],
  'mail-cv': ['CVs in the inbox', 'Sort CVs that arrive by email for hiring and book interviews in the calendar'],
  'mail-suppliers': ['Supplier correspondence', 'Sort supplier emails and link each one to the open purchase orders'],
  'mail-digest': ['Morning email digest', 'A daily summary of the most important emails, sent to the manager as a morning notification'],
  'mail-legal-notices': ['Legal notices by email', 'Watch for any notarised notice that arrives by email and set the hearing date'],

  'fin-rent-income': ['Monthly rental income', 'Collect the rent from each tenant and post the income to the general ledger'],
  'fin-marketing-budget': ['Marketing budget and return', 'Compare the marketing budget with the ad return of each campaign'],
};

/** Scenarios whose area differs from the list they sit in. */
const AREA_OF: Record<string, TemplateArea> = {
  'fin-payroll': 'hr',
  'lgl-labour': 'hr',
  'lgl-rent': 'real_estate',
  'lgl-property': 'real_estate',
  'ops-new-hire': 'hr',
  'ops-leave': 'hr',
  'ops-invoice-intake': 'email',
  'ops-meetings': 'email',
  'x-employee-exit': 'hr',
  'x-invoice-gate': 'finance',
  'x-sanctions-payment': 'finance',
  'x-supplier-breach': 'legal',
  'x-debt-to-court': 'legal',
  'x-new-customer': 'legal',
  'x-contract-renewal': 'legal',
  'x-construction': 'legal',
};

const scenarios = (group: TemplateGroup, area: TemplateArea, list: Scenario[]): AutomationTemplate[] =>
  list.map(([id, title, prompt, agents]) => {
    const [title_en, prompt_en] = SCENARIO_EN[id] ?? [title, prompt];
    return { id, title, prompt, title_en, prompt_en, group, area: AREA_OF[id] ?? area, agents, kind: 'scenario' };
  });

/** Agents of the operations company that serve HR or the mailbox. */
const AGENT_AREA: Record<string, TemplateArea> = {
  'FIN-013': 'hr', 'FIN-014': 'hr', 'LGL-014': 'hr', 'LGL-034': 'hr',
  'OPS-018': 'hr', 'OPS-019': 'hr', 'OPS-020': 'hr', 'OPS-021': 'hr', 'OPS-022': 'hr',
  'OPS-024': 'email', 'OPS-025': 'email', 'OPS-023': 'email',
};

const COMPANY_AREA: Record<CompanyId, TemplateArea> = {
  finance: 'finance', legal: 'legal', operations: 'operations', marketing: 'marketing', real_estate: 'real_estate',
};

const ARABIC = /[؀-ۿ]/;

/** One template per agent, from its Arabic keywords (English ones as a last resort). */
const perAgent: AutomationTemplate[] = AGENTS_CATALOG.map(agent => {
  const arabic = agent.keywords.filter(k => ARABIC.test(k));
  const words = (arabic.length ? arabic : agent.keywords).slice(0, 2);
  return {
    id: `agent-${agent.id.toLowerCase()}`,
    title: agent.name_ar,
    prompt: `أتمتة ${words.join(' و')} تلقائياً من البداية حتى التسليم`,
    title_en: agent.name_en,
    prompt_en: `Automate the ${agent.name_en}'s work from start to delivery`,
    group: agent.company,
    area: AGENT_AREA[agent.id] ?? COMPANY_AREA[agent.company],
    agents: [agent.id],
    kind: 'agent',
  };
});

export const AUTOMATION_TEMPLATES: AutomationTemplate[] = [
  ...scenarios('marketing', 'marketing', MARKETING),
  ...scenarios('real_estate', 'real_estate', REAL_ESTATE),
  ...scenarios('legal', 'legal', [...LEGAL, ...LEGAL_MORE]),
  ...scenarios('operations', 'hr', HR),
  ...scenarios('finance', 'finance', [...FINANCE, ...FINANCE_MORE]),
  ...scenarios('operations', 'email', EMAIL),
  ...scenarios('operations', 'operations', OPERATIONS),
  ...scenarios('cross', 'operations', CROSS),
  ...perAgent,
];

/** The template's title and prompt as the page shows them (the router always gets the Arabic `prompt`). */
export function templateText(template: AutomationTemplate, locale: string): { title: string; prompt: string } {
  return locale === 'en' ? { title: template.title_en, prompt: template.prompt_en } : { title: template.title, prompt: template.prompt };
}

export const TEMPLATE_GROUP_LABELS_EN: Record<TemplateGroup, string> = {
  cross: 'Cross-company',
  finance: 'Finance',
  legal: 'Legal',
  operations: 'Operations',
  marketing: 'Marketing',
  real_estate: 'Real estate',
};

export const TEMPLATE_GROUP_LABELS: Record<TemplateGroup, string> = {
  cross: 'بين الشركات',
  finance: 'المالية',
  legal: 'القانونية',
  operations: 'العمليات',
  marketing: 'التسويق',
  real_estate: 'العقارات',
};
