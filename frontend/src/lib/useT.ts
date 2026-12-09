'use client';

import { useParams } from 'next/navigation';
import { DEFAULT_LOCALE, isLocale, type Locale } from '@/lib/i18n';

/** The page's locale, from the [locale] segment of the address. */
export function useLocale(): Locale {
  const params = useParams<{ locale?: string }>();
  const value = params?.locale ?? '';
  return isLocale(value) ? value : DEFAULT_LOCALE;
}

/** `t('عربي', 'English')` picks the text for the page's locale. */
export function useT(): (ar: string, en: string) => string {
  const english = useLocale() === 'en';
  return (ar, en) => (english ? en : ar);
}
