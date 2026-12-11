import type { MetadataRoute } from 'next';
import { LOCALES } from '@/lib/i18n';
import { PUBLIC_PAGES, SITE_URL } from '@/lib/seo/site';

/** /sitemap.xml: each public page in Arabic and English, each pointing at the other. */
export default function sitemap(): MetadataRoute.Sitemap {
  return PUBLIC_PAGES.flatMap(page =>
    LOCALES.map(locale => ({
      url: `${SITE_URL}/${locale}${page}`,
      changeFrequency: page === '' ? ('weekly' as const) : ('monthly' as const),
      priority: page === '' ? 1 : 0.6,
      alternates: { languages: Object.fromEntries(LOCALES.map(other => [other, `${SITE_URL}/${other}${page}`])) },
    })),
  );
}
