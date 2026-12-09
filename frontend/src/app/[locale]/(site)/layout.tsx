import type { ReactNode } from 'react';
import { DesertStage } from '@/components/landing/desert/DesertStage';
import { SiteFooter } from '@/components/site/SiteFooter';
import { SiteNav } from '@/components/site/SiteNav';
import { DIRECTION, tr } from '@/lib/i18n';
import { siteLocale } from '@/lib/landing/site';

/**
 * The public website: a top bar that leads into the app, and the footer. No side menu.
 * One day in the desert sits behind every page here and stays mounted between them.
 */
export default async function SiteLayout({ children, params }: { children: ReactNode; params: Promise<{ locale: string }> }) {
  const locale = siteLocale((await params).locale);
  return (
    <div className="desert" dir={DIRECTION[locale]}>
      <DesertStage leftToRight={locale === 'en'} label={tr(locale, 'أقسام الصفحة', 'Sections of this page')} />
      <div className="desert-above">
        <SiteNav locale={locale} />
        <main id="content">{children}</main>
        <SiteFooter locale={locale} />
      </div>
    </div>
  );
}
