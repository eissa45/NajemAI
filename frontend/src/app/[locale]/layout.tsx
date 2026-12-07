import type { Metadata, Viewport } from 'next';
import { Readex_Pro } from 'next/font/google';
import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { Toaster } from 'sonner';
import { SiteFooter } from '@/components/site/SiteFooter';
import { SiteNav } from '@/components/site/SiteNav';
import { DIRECTION, LOCALES, isLocale } from '@/lib/i18n';
import '../globals.css';

const readex = Readex_Pro({
  subsets: ['arabic', 'latin'],
  variable: '--font-readex',
  display: 'swap',
});

export const metadata: Metadata = {
  title: { default: 'نجم للذكاء الاصطناعي', template: '%s · نجم' },
  description: 'منصة إماراتية لتنسيق 189 وكيلاً ذكياً في المالية والقانون والعمليات والتسويق والعقارات: منشئ سير العمل وتدقيق فواتير المشتريات.',
  icons: { icon: '/assets/branding/najem-icon.png' },
  robots: { index: false, follow: false },
};

export const viewport: Viewport = { themeColor: '#060D1E', colorScheme: 'dark' };

export const dynamicParams = false;

export function generateStaticParams() {
  return LOCALES.map(locale => ({ locale }));
}

export default async function LocaleLayout({ children, params }: { children: ReactNode; params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();

  return (
    <html lang={locale} dir={DIRECTION[locale]} className={readex.variable}>
      <body>
        <a href="#content" className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:start-3 focus:z-50 focus:rounded-xl focus:bg-najem-cyan focus:px-4 focus:py-2 focus:text-night">
          انتقل إلى المحتوى
        </a>
        <SiteNav locale={locale} />
        {/* The page scrolls as a whole; nothing clips content below the first screen. */}
        <main id="content">{children}</main>
        <SiteFooter locale={locale} />
        <Toaster dir={DIRECTION[locale]} theme="dark" position="top-center" richColors closeButton />
      </body>
    </html>
  );
}
