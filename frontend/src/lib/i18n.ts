/** The app is Arabic and right-to-left; the [locale] segment leaves room for more languages. */
export const LOCALES = ['ar'] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = 'ar';
export const DIRECTION: Record<Locale, 'rtl' | 'ltr'> = { ar: 'rtl' };

export function isLocale(value: string): value is Locale {
  return (LOCALES as readonly string[]).includes(value);
}
