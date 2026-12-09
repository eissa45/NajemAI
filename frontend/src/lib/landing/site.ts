import { AGENTS_CATALOG, NAJEM_CATALOG } from '@/lib/agents/catalog';
import { DEFAULT_LOCALE, isLocale, type Locale } from '@/lib/i18n';
import { landingCopy } from '@/lib/landing/copy';


export function siteLocale(value: string): Locale {
  return isLocale(value) ? value : DEFAULT_LOCALE;
}

/** The site's words for a locale, with the catalog's real numbers filled in. */
export function siteCopy(locale: string) {
  return landingCopy(siteLocale(locale), {
    agents: AGENTS_CATALOG.length,
    threshold: NAJEM_CATALOG.routing.threshold_aed.toLocaleString('en-US'),
    localModel: NAJEM_CATALOG.routing.local_model,
  });
}
