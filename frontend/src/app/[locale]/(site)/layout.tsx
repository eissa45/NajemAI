import type { ReactNode } from 'react';
import { WorldProvider } from '@/components/landing/hero/World';
import { SiteFooter } from '@/components/site/SiteFooter';
import { SiteNav } from '@/components/site/SiteNav';
import { COMPANIES } from '@/lib/agents/catalog';

/**
 * The public website: a top bar that leads into the app, and the footer. No side menu.
 * One 3D place sits behind every page here and stays mounted between them.
 */
export default async function SiteLayout({ children, params }: { children: ReactNode; params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  return (
    <WorldProvider counts={COMPANIES.map(company => company.agent_count)} leftToRight={locale === 'en'}>
      <SiteNav locale={locale} />
      <main id="content">{children}</main>
      <SiteFooter locale={locale} />
    </WorldProvider>
  );
}
