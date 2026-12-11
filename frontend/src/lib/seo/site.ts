/** The public address of the site, for robots.txt, the sitemap and canonical links. */
export const SITE_URL = (process.env.NAJEM_SITE_URL ?? 'https://najemai.ae').replace(/\/+$/, '');

/** Public pages search engines may list, by path after the locale ('' is the home page). */
export const PUBLIC_PAGES = ['', '/plans', '/privacy'] as const;

/** App pages behind sign-in: never listed. */
export const PRIVATE_PAGES = ['account', 'admin', 'chat', 'invoices', 'performance', 'saved-workflows', 'settings', 'workflow'] as const;

/**
 * Metadata that opens one public page to search engines. The locale layout keeps every
 * other page out of the index.
 */
export function indexable(locale: string, page: (typeof PUBLIC_PAGES)[number]) {
  return {
    robots: { index: true, follow: true },
    alternates: {
      canonical: `${SITE_URL}/${locale}${page}`,
      languages: { ar: `${SITE_URL}/ar${page}`, en: `${SITE_URL}/en${page}` },
    },
  };
}
