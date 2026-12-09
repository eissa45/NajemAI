/**
 * Designs for decks and documents written in the chat. Each one is used three times over, so
 * the colours live here once: the on-screen preview, the PowerPoint or Word file, and the PDF.
 * These are the colours of the user's file, not of Najem's interface.
 */

export type SlideLayout = 'night' | 'creek' | 'oasis' | 'pearl';

export interface SlideTheme {
  id: SlideLayout;
  name: string;
  /** One line on where it suits. */
  use: string;
  bg: string;
  title: string;
  text: string;
  muted: string;
  accent: string;
  /** The second colour: a band, a panel or an arc, depending on the layout. */
  band: string;
  /** Text on the band. */
  onBand: string;
}

export const SLIDE_THEMES: SlideTheme[] = [
  {
    id: 'night', name: 'ليل نجم', use: 'للمستثمرين ومجالس الإدارة',
    bg: '#160C2E', title: '#F6F0FF', text: '#DCD2F0', muted: '#9C8FBF', accent: '#D4AF37', band: '#2A1A52', onBand: '#F6F0FF',
  },
  {
    id: 'creek', name: 'الخور', use: 'للتقارير والنتائج',
    bg: '#F4F8FB', title: '#0B2545', text: '#22384F', muted: '#6B7F93', accent: '#13A89E', band: '#0B2545', onBand: '#FFFFFF',
  },
  {
    id: 'oasis', name: 'الواحة', use: 'للخطط والعروض التعريفية',
    bg: '#F5F7F2', title: '#1F4D3A', text: '#2F3E35', muted: '#6E7D72', accent: '#B8922A', band: '#1F4D3A', onBand: '#F5F7F2',
  },
  {
    id: 'pearl', name: 'اللؤلؤ', use: 'للتسويق والإطلاقات',
    bg: '#FFFFFF', title: '#1B1530', text: '#3A3550', muted: '#8A86A0', accent: '#E0516F', band: '#FCE4EA', onBand: '#1B1530',
  },
];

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

export const slideTheme = (id: string | null | undefined) => SLIDE_THEMES.find(t => t.id === id) ?? SLIDE_THEMES[0];
export const docTheme = (id: string | null | undefined) => DOC_THEMES.find(t => t.id === id) ?? DOC_THEMES[0];

/** A short deck in the shape the model writes, so a design can be downloaded before any chat. */
export const SAMPLE_DECK = `## الشريحة 1: عرض تعريفي بشركتك
- اسم الشركة وشعارها
- ديسمبر 2026
ملاحظات المتحدث: رحّب بالحضور وعرّف بنفسك في جملة واحدة.

## الشريحة 2: من نحن
- نخدم الشركات الصغيرة والمتوسطة في الإمارات منذ 2015
- فريق من 40 مختصاً في دبي وأبوظبي
- أكثر من 300 عميل نشط
ملاحظات المتحدث: ركّز على ما يميزكم عن غيركم.

## الشريحة 3: ما نقدّمه
- الخدمة الأولى ووصفها في سطر
- الخدمة الثانية ووصفها في سطر
- الخدمة الثالثة ووصفها في سطر

## الشريحة 4: أرقام العام
- نمو الإيرادات 28%
- رضا العملاء 94%
- زمن الاستجابة أقل من ساعتين

## الشريحة 5: الخطوة التالية
- موعد للاجتماع القادم
- جهة التواصل: الاسم ورقم الهاتف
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
