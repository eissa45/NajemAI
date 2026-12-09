import type { Metadata, Viewport } from 'next';
import { Montserrat, Playfair_Display, Readex_Pro } from 'next/font/google';
import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { THEME_SCRIPT, ThemedToaster } from '@/components/site/Theme';
import { DIRECTION, LOCALES, isLocale } from '@/lib/i18n';
import '../globals.css';

const readex = Readex_Pro({
  subsets: ['arabic', 'latin'],
  variable: '--font-readex',
  display: 'swap',
});

// Brand type: Montserrat for the interface, Playfair Display for the wordmark and headings.
const montserrat = Montserrat({ subsets: ['latin'], variable: '--font-montserrat', display: 'swap' });
const playfair = Playfair_Display({ subsets: ['latin'], variable: '--font-playfair', display: 'swap' });

export const metadata: Metadata = {
  title: { default: 'نجم للذكاء الاصطناعي', template: '%s · نجم' },
  description: 'منصة إماراتية لتنسيق 189 وكيلاً ذكياً في المالية والقانون والعمليات والتسويق والعقارات: منشئ سير العمل وتدقيق فواتير المشتريات.',
  icons: { icon: '/assets/branding/najem-mark.svg' },
  robots: { index: false, follow: false },
};

export const viewport: Viewport = { themeColor: '#0D0B0E', colorScheme: 'dark light' };

export const dynamicParams = false;

export function generateStaticParams() {
  return LOCALES.map(locale => ({ locale }));
}

export default async function LocaleLayout({ children, params }: { children: ReactNode; params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();

  return (
    <html lang={locale} dir={DIRECTION[locale]} className={`${readex.variable} ${montserrat.variable} ${playfair.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body>
        <a href="#content" className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:start-3 focus:z-50 focus:rounded-xl focus:bg-accent focus:px-4 focus:py-2 focus:text-night">
          {locale === 'en' ? 'Skip to content' : 'انتقل إلى المحتوى'}
        </a>
        {children}
        <ThemedToaster dir={DIRECTION[locale]} position="top-center" richColors closeButton />
      </body>
    </html>
  );
}
