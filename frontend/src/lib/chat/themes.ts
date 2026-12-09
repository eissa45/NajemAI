/**
 * Designs for decks and documents written in the chat. Each one is used three times over, so
 * the colours live here once: the on-screen preview, the PowerPoint or Word file, and the PDF.
 * These are the colours of the user's file, not of Najem's interface.
 */

export { SLIDE_DESIGNS as SLIDE_THEMES, slideDesign as slideTheme } from '@/lib/chat/slideScene';
export type { SlideDesign as SlideTheme } from '@/lib/chat/slideScene';

export type DocLayout = 'formal' | 'modern' | 'minimal' | 'oasis';

export interface DocTheme {
  id: DocLayout;
  name: string;
  use: string;
  paper: string;
  title: string;
  heading: string;
  text: string;
  muted: string;
  accent: string;
  /** The header band, where the layout has one. */
  band: string;
  onBand: string;
}

export const DOC_THEMES: DocTheme[] = [
  {
    id: 'formal', name: 'رسمي', use: 'للعقود والخطابات',
    paper: '#FFFFFF', title: '#0B2545', heading: '#0B2545', text: '#1F2937', muted: '#6B7280', accent: '#B8922A', band: '#FFFFFF', onBand: '#0B2545',
  },
  {
    id: 'modern', name: 'حديث', use: 'للعروض والمقترحات',
    paper: '#FFFFFF', title: '#3B1F8F', heading: '#5B2FD6', text: '#1F1B2E', muted: '#6B6680', accent: '#7C4DFF', band: '#5B2FD6', onBand: '#FFFFFF',
  },
  {
    id: 'minimal', name: 'مختصر', use: 'للسياسات والمذكرات',
    paper: '#FFFFFF', title: '#111827', heading: '#111827', text: '#262626', muted: '#737373', accent: '#111827', band: '#FFFFFF', onBand: '#111827',
  },
  {
    id: 'oasis', name: 'الواحة', use: 'للتقارير والخطط',
    paper: '#FBFCF8', title: '#F5F7F2', heading: '#1F4D3A', text: '#26332B', muted: '#6E7D72', accent: '#B8922A', band: '#1F4D3A', onBand: '#F5F7F2',
  },
];

export const docTheme = (id: string | null | undefined) => DOC_THEMES.find(t => t.id === id) ?? DOC_THEMES[0];

/** A short deck in the shape the model writes, so a design can be downloaded before any chat. */
export const SAMPLE_DECK = `## الشريحة 1: تقرير الأداء السنوي 2026
- نموّ مستدام في خدمات الشركات بدولة الإمارات
- إدارة الاستراتيجية | ديسمبر 2026
- 12 مدينة نخدمها
- أكثر من 300 عميل نشط
- نمو الإيرادات 28%
ملاحظات المتحدث: رحّب بالحضور واعرض الرسالة الرئيسية في جملة واحدة.

## الشريحة 2: من نحن
- نخدم الشركات الصغيرة والمتوسطة في الإمارات منذ 2015
- فريق من 40 مختصاً في دبي وأبوظبي والشارقة
- شراكات مع أبرز الجهات الحكومية وشبه الحكومية
- مكتب جديد في العين خلال الربع الأول

## الشريحة 3: ما نقدّمه
- الاستشارات: خطط تشغيل وتسعير مبنية على بيانات كل منشأة
- التقنية: أنظمة فوترة وموارد بشرية جاهزة للربط
- التدريب: برامج قصيرة لفرق المبيعات وخدمة العملاء

## الشريحة 4: أرقام العام
- نمو الإيرادات 28%
- رضا العملاء 94%
- 1.2 مليون معاملة مكتملة
- زمن الاستجابة أقل من ساعتين
ملاحظات المتحدث: توقّف عند رقم رضا العملاء واشرح ما رفعه.

## الشريحة 5: خطة 2027
- التوسع إلى سوقين خليجيين
- إطلاق بوابة العملاء الذاتية
- رفع نسبة التوطين في الفريق إلى 20%
- تقليص زمن التسليم بمقدار الثلث
- شهادة ISO 27001 لأمن المعلومات
- برنامج ولاء للعملاء الحاليين

## الشريحة 6: الخطوة التالية
- اجتماع لاعتماد الخطة في يناير
- جهة التواصل: إدارة الاستراتيجية
- البريد: strategy@company.ae
ملاحظات المتحدث: اختم بطلب واضح ومحدد.`;

export const SAMPLE_DOCUMENT = `# خطاب عرض وظيفي

**التاريخ:** 9 ديسمبر 2026
**إلى:** اسم المرشح

## مقدمة
يسرّنا أن نعرض عليك وظيفة محاسب في شركتنا، بعد المقابلات التي أجريناها معك. نرى في خبرتك إضافة لفريق المالية.

## تفاصيل العرض
- المسمى الوظيفي: محاسب
- مكان العمل: دبي
- تاريخ المباشرة: 1 يناير 2027
- الراتب الشهري الإجمالي: 12,000 درهم

## المزايا
1. إجازة سنوية مدفوعة 30 يوماً
2. تأمين صحي للموظف وأسرته
3. تذكرة سفر سنوية

## القبول
نرجو تأكيد قبولك بالتوقيع على هذا الخطاب وإعادته خلال سبعة أيام من تاريخه.

**مع خالص التحية،**
مدير الموارد البشرية`;
