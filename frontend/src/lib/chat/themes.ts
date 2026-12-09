/**
 * Designs for decks and documents written in the chat. Each one is used three times over, so
 * the colours live here once: the on-screen preview, the PowerPoint or Word file, and the PDF.
 * These are the colours of the user's file, not of Najem's interface.
 */

export { SLIDE_DESIGNS as SLIDE_THEMES, slideDesign as slideTheme } from '@/lib/chat/slideScene';
export type { SlideDesign as SlideTheme } from '@/lib/chat/slideScene';

/** How a document design dresses its title and headings; the screen, Word and PDF all read these. */
export interface DocTheme {
  id: string;
  name: string;
  use: string;
  /** The name and line shown on /en. */
  name_en: string;
  use_en: string;
  paper: string;
  title: string;
  heading: string;
  text: string;
  muted: string;
  accent: string;
  /** The header band, where the layout has one. */
  band: string;
  onBand: string;
  /** A soft fill behind headings, for `headingStyle: 'tint'`. */
  surface: string;
  /** The title sits on a full-width band of `band`. */
  banded: boolean;
  titleAlign: 'center' | 'start';
  /** The line under the title: a double rule, a hairline, a thick accent bar, or none. */
  titleRule: 'double' | 'thin' | 'thick' | 'none';
  /** Smaller title, for short memos. */
  compact: boolean;
  /** Main headings: plain, an accent bar at the start, an accent underline, or a tinted strip. */
  headingStyle: 'plain' | 'bar' | 'underline' | 'tint';
  /** A thin accent strip across the top when the document has no title. */
  strip: boolean;
  serif: boolean;
  /** A photograph across the top of the first page, above the title (public/assets/designs). */
  image?: string;
}

type DocBase = Omit<DocTheme, 'surface' | 'banded' | 'titleAlign' | 'titleRule' | 'compact' | 'headingStyle' | 'strip' | 'serif'> & { surface?: string };
const doc = (base: DocBase, style: Partial<DocTheme>): DocTheme => ({
  banded: false, titleAlign: 'start', titleRule: 'none', compact: false, headingStyle: 'plain', strip: true, serif: false,
  ...base, surface: base.surface ?? '#F4F4F5', ...style,
});

export const DOC_THEMES: DocTheme[] = [
  doc({
    id: 'formal', name: 'رسمي', use: 'للعقود والخطابات',
    name_en: 'Formal', use_en: 'For contracts and letters',
    paper: '#FFFFFF', title: '#0B2545', heading: '#0B2545', text: '#1F2937', muted: '#6B7280', accent: '#B8922A', band: '#FFFFFF', onBand: '#0B2545',
  }, { titleAlign: 'center', titleRule: 'double' }),
  doc({
    id: 'modern', name: 'حديث', use: 'للعروض والمقترحات',
    name_en: 'Modern', use_en: 'For proposals and pitches',
    paper: '#FFFFFF', title: '#3B1F8F', heading: '#5B2FD6', text: '#1F1B2E', muted: '#6B6680', accent: '#7C4DFF', band: '#5B2FD6', onBand: '#FFFFFF',
  }, { banded: true, headingStyle: 'bar' }),
  doc({
    id: 'minimal', name: 'مختصر', use: 'للسياسات والمذكرات',
    name_en: 'Concise', use_en: 'For policies and memos',
    paper: '#FFFFFF', title: '#111827', heading: '#111827', text: '#262626', muted: '#737373', accent: '#111827', band: '#FFFFFF', onBand: '#111827',
  }, { titleRule: 'thin', compact: true, strip: false }),
  doc({
    id: 'oasis', name: 'الواحة', use: 'للتقارير والخطط',
    name_en: 'Oasis', use_en: 'For reports and plans',
    paper: '#FBFCF8', title: '#F5F7F2', heading: '#1F4D3A', text: '#26332B', muted: '#6E7D72', accent: '#B8922A', band: '#1F4D3A', onBand: '#F5F7F2',
  }, { banded: true, titleRule: 'thick', headingStyle: 'underline' }),
  doc({
    id: 'royal', name: 'العنابي', use: 'للمراسلات الرسمية والشهادات',
    name_en: 'Maroon', use_en: 'For official letters and certificates',
    paper: '#FFFDF9', title: '#5E1220', heading: '#7A1A2B', text: '#2E2124', muted: '#7D6B6E', accent: '#8E1B2E', band: '#FFFDF9', onBand: '#5E1220',
  }, { titleAlign: 'center', titleRule: 'double', headingStyle: 'underline', serif: true }),
  doc({
    id: 'sea', name: 'البحر', use: 'للمقترحات الفنية والخدمات',
    name_en: 'Sea', use_en: 'For technical proposals and services',
    paper: '#FFFFFF', title: '#FFFFFF', heading: '#0E4D64', text: '#1E2F36', muted: '#5F7880', accent: '#1A9BB5', band: '#0E4D64', onBand: '#FFFFFF',
  }, { banded: true, headingStyle: 'bar' }),
  doc({
    id: 'sand', name: 'الرمل', use: 'للدراسات والتقارير المطوّلة',
    name_en: 'Sand', use_en: 'For studies and long reports',
    paper: '#FBF7EF', title: '#3D2B1F', heading: '#6B4526', text: '#33281F', muted: '#85715E', accent: '#C08A3E', band: '#FBF7EF', onBand: '#3D2B1F',
    surface: '#F1E6D2',
  }, { titleRule: 'thick', headingStyle: 'tint', serif: true }),
  doc({
    id: 'graphite', name: 'الجرافيت', use: 'للشركات والتقارير التنفيذية',
    name_en: 'Graphite', use_en: 'For corporate and executive reports',
    paper: '#FFFFFF', title: '#FFFFFF', heading: '#1F2328', text: '#24292F', muted: '#6E7781', accent: '#D4A017', band: '#1F2328', onBand: '#FFFFFF',
  }, { banded: true, titleRule: 'thick', headingStyle: 'underline' }),
  doc({
    id: 'garden', name: 'الحديقة', use: 'للخطط والمبادرات',
    name_en: 'Garden', use_en: 'For plans and initiatives',
    paper: '#FFFFFF', title: '#1E5631', heading: '#2F7A4D', text: '#243328', muted: '#6B7D70', accent: '#3A8D5C', band: '#FFFFFF', onBand: '#1E5631',
  }, { titleRule: 'thin', headingStyle: 'bar' }),
  doc({
    id: 'lavender', name: 'الخزامى', use: 'للأدلة والإجراءات الداخلية',
    name_en: 'Lavender', use_en: 'For guides and internal procedures',
    paper: '#FFFFFF', title: '#3E2A78', heading: '#5A3FA0', text: '#2A2438', muted: '#746C86', accent: '#6B4FA0', band: '#EFEAF8', onBand: '#3E2A78',
    surface: '#F3EFFA',
  }, { banded: true, headingStyle: 'tint', serif: true }),
  doc({
    id: 'capital-doc', name: 'العاصمة', use: 'للتقارير الاستثمارية',
    name_en: 'Capital', use_en: 'For investment reports',
    paper: '#FFFFFF', title: '#FFFFFF', heading: '#24375A', text: '#2B3447', muted: '#6F7885', accent: '#C74257', band: '#24375A', onBand: '#FFFFFF',
  }, { banded: true, titleRule: 'thick', headingStyle: 'underline', image: '/assets/designs/capital.jpg' }),
  doc({
    id: 'resort-doc', name: 'الضيافة', use: 'لعروض الفنادق والمشاريع',
    name_en: 'Hospitality', use_en: 'For hotel and project proposals',
    paper: '#FFFFFF', title: '#24375A', heading: '#24375A', text: '#2B3447', muted: '#6F7885', accent: '#C74257', band: '#FFFFFF', onBand: '#24375A',
    surface: '#F3F5F9',
  }, { titleRule: 'thick', headingStyle: 'bar', image: '/assets/designs/resort.jpg' }),
  doc({
    id: 'colonnade-doc', name: 'الرواق', use: 'للدراسات العقارية',
    name_en: 'Colonnade', use_en: 'For real estate studies',
    paper: '#FFFFFF', title: '#24375A', heading: '#24375A', text: '#2B3447', muted: '#6F7885', accent: '#C74257', band: '#FFFFFF', onBand: '#24375A',
    surface: '#F1F3F7',
  }, { titleRule: 'thin', headingStyle: 'tint', image: '/assets/designs/arches.jpg' }),
  doc({
    id: 'navy-crimson', name: 'الكحلي والقرمزي', use: 'للخطابات الرسمية ومحاضر المجالس',
    name_en: 'Navy and crimson', use_en: 'For official letters and board minutes',
    paper: '#FFFFFF', title: '#24375A', heading: '#24375A', text: '#2B3447', muted: '#6F7885', accent: '#C74257', band: '#FFFFFF', onBand: '#24375A',
  }, { titleAlign: 'center', titleRule: 'double', headingStyle: 'bar' }),
  doc({
    id: 'archway-doc', name: 'البوابة', use: 'للسياسات والتقارير الداخلية',
    name_en: 'Archway', use_en: 'For policies and internal reports',
    paper: '#FFFFFF', title: '#FFFFFF', heading: '#24375A', text: '#2B3447', muted: '#6F7885', accent: '#C74257', band: '#24375A', onBand: '#FFFFFF',
    surface: '#EEF1F6',
  }, { banded: true, headingStyle: 'tint' }),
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
