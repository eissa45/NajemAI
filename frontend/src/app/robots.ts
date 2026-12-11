import type { MetadataRoute } from 'next';
import { LOCALES } from '@/lib/i18n';
import { PRIVATE_PAGES, SITE_URL } from '@/lib/seo/site';

/** /robots.txt: the public pages are open; the API and the signed-in app are not. */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: '*',
      allow: '/',
      disallow: ['/api/', ...LOCALES.flatMap(locale => PRIVATE_PAGES.map(page => `/${locale}/${page}`))],
    },
    sitemap: `${SITE_URL}/sitemap.xml`,
    host: SITE_URL,
  };
}
