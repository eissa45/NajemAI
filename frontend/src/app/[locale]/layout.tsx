import type { Metadata, Viewport } from 'next';
import { IBM_Plex_Sans_Arabic, Montserrat, Playfair_Display } from 'next/font/google';
import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { THEME_SCRIPT, ThemedToaster } from '@/components/site/Theme';
import { DIRECTION, LOCALES, isLocale } from '@/lib/i18n';
import '../globals.css';

// Arabic text: IBM Plex Sans Arabic, calm and open at small sizes.
const arabic = IBM_Plex_Sans_Arabic({
  subsets: ['arabic', 'latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-arabic',
  display: 'swap',
});

// Brand type: Montserrat for the interface, Playfair Display for the wordmark and headings.
const montserrat = Montserrat({ subsets: ['latin'], variable: '--font-montserrat', display: 'swap' });
const playfair = Playfair_Display({ subsets: ['latin'], variable: '--font-playfair', display: 'swap' });

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const english = (await params).locale === 'en';
  return {
    title: english ? { default: 'Najem AI', template: '%s · Najem' } : { default: 'نجم للذكاء الاصطناعي', template: '%s · نجم' },
    description: english
      ? 'A UAE platform that coordinates 196 AI agents across finance, legal, operations, marketing and real estate: a workflow builder and purchase invoice audit.'
      : 'منصة إماراتية لتنسيق 196 وكيلاً ذكياً في المالية والقانون والعمليات والتسويق والعقارات: منشئ سير العمل وتدقيق فواتير المشتريات.',
    icons: {
      icon: [
        { url: '/favicon.ico', sizes: 'any' },
        { url: '/assets/branding/favicon.svg', type: 'image/svg+xml' },
      ],
      apple: '/assets/branding/apple-touch-icon.png',
    },
    robots: { index: false, follow: false },
  };
}

export const viewport: Viewport = { themeColor: '#1A0B2E', colorScheme: 'dark light' };

export const dynamicParams = false;

export function generateStaticParams() {
  return LOCALES.map(locale => ({ locale }));
}

export default async function LocaleLayout({ children, params }: { children: ReactNode; params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();

  return (
    <html lang={locale} dir={DIRECTION[locale]} className={`${arabic.variable} ${montserrat.variable} ${playfair.variable}`} suppressHydrationWarning>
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
