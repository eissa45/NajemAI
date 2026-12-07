import type { ReactNode } from 'react';
import { SiteFooter } from '@/components/site/SiteFooter';
import { SiteNav } from '@/components/site/SiteNav';

/** The public website: a top bar that leads into the app, and the footer. No side menu. */
export default async function SiteLayout({ children, params }: { children: ReactNode; params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  return (
    <>
      <SiteNav locale={locale} />
      <main id="content">{children}</main>
      <SiteFooter locale={locale} />
    </>
  );
}
