/**
 * Arabic is the product's first language; the site and the app also run in English under /en/….
 * Addresses without a locale go to Arabic (see middleware).
 */
export const LOCALES = ['ar', 'en'] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = 'ar';
export const DIRECTION: Record<Locale, 'rtl' | 'ltr'> = { ar: 'rtl', en: 'ltr' };

export function isLocale(value: string): value is Locale {
  return (LOCALES as readonly string[]).includes(value);
}

/** The English text on /en/…, the Arabic text everywhere else. For server code and plain modules. */
export function tr(locale: string | undefined, ar: string, en: string): string {
  return locale === 'en' ? en : ar;
}
