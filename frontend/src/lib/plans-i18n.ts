/**
 * English for the plan texts the server sends in Arabic only (names, audiences, features:
 * backend/database/migrations/2026_12_09_000001_add_workflow_owners_and_plans.php).
 * An administrator can rename a plan or change a feature; text not listed here shows as sent.
 * Safe for client and server code alike (no server imports).
 */
const ENGLISH: Record<string, string> = {
  // names and tiers
  'البداية': 'Starter',
  'الأعمال': 'Business',
  'المؤسسات': 'Enterprise',
  'التجربة المجانية': 'Free trial',
  'مسؤول': 'Administrator',
  // audiences
  'لصاحب العمل المستقل والمكتب الصغير': 'For freelancers and small offices',
  'للشركات الصغيرة والمتوسطة': 'For small and medium-sized businesses',
  'للمنشآت ذات الأقسام المتعددة': 'For organisations with several departments',
  // features
  'مستخدم واحد': 'One user',
  'محادثة نجم وإعداد المستندات والعروض': 'Najem chat, documents and presentations',
  '10 مسارات أتمتة محفوظة': '10 saved automation workflows',
  'تدقيق 50 فاتورة شراء في الشهر': 'Checks for 50 purchase invoices a month',
  'دعم بالبريد الإلكتروني': 'Email support',
  'حتى 5 مستخدمين': 'Up to 5 users',
  'كل ما في باقة البداية': 'Everything in Starter',
  '50 مسار أتمتة محفوظاً': '50 saved automation workflows',
  'تدقيق 300 فاتورة شراء في الشهر': 'Checks for 300 purchase invoices a month',
  'السياق القانوني على النموذج المحلي': 'Legal questions with organisation memory',
  'الأسئلة القانونية مع ذاكرة المنشأة': 'Legal questions with organisation memory',
  'ملفات المنشأة وذاكرتها': 'Organisation files and memory',
  'دعم خلال يوم عمل واحد': 'Support within one working day',
  'حتى 20 مستخدماً': 'Up to 20 users',
  'كل ما في باقة الأعمال': 'Everything in Business',
  'مسارات أتمتة بلا حد': 'Unlimited automation workflows',
  'تدقيق 1,500 فاتورة شراء في الشهر': 'Checks for 1,500 purchase invoices a month',
  'تصعيد الاعتماد عبر واتساب للإدارة': 'Approval escalation to management on WhatsApp',
  'جلسة تهيئة وتدريب للفريق': 'Onboarding and training session for your team',
  'دعم بأولوية في اليوم نفسه': 'Priority same-day support',
};

/** A plan text from the server in the page's language: the English when known, else as sent. */
export function planText(locale: string | undefined, arabic: string): string {
  return locale === 'en' ? (ENGLISH[arabic.trim()] ?? arabic) : arabic;
}
