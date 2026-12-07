'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { NajemBrandMark } from '@/components/branding/NajemBrandMark';
import { cn } from '@/lib/utils';

const LINKS = [
  // On phones the logo is the way home, so both app links fit beside it.
  { href: '', label: 'الرئيسية', wide: true },
  { href: '/workflow', label: 'منشئ سير العمل' },
  { href: '/invoices/audit', label: 'تدقيق الفواتير' },
];

/** Floating glass bar. The lockup sits on a light badge so its navy wordmark stays readable. */
export function SiteNav({ locale }: { locale: string }) {
  const pathname = usePathname();
  return (
    <header className="sticky top-3 z-40 mx-auto mt-3 w-[min(72rem,calc(100%-1.5rem))]">
      <nav
        aria-label="التنقل الرئيسي"
        className="flex items-center gap-2 rounded-[20px] bg-night/70 p-2 shadow-raised backdrop-blur-xl sm:gap-4"
      >
        <Link href={`/${locale}`} className="shrink-0 rounded-[14px] bg-[#F4F7FC] px-3 py-1.5" aria-label="نجم للذكاء الاصطناعي — الرئيسية">
          <NajemBrandMark height={30} priority />
        </Link>
        <ul className="relative flex min-w-0 flex-1 items-center gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {LINKS.map(link => {
            const href = `/${locale}${link.href}`;
            const current = link.href === '' ? pathname === href : pathname.startsWith(href);
            return (
              <li key={link.href} className={cn('shrink-0', 'wide' in link && 'hidden sm:block')}>
                <Link
                  href={href}
                  aria-current={current ? 'page' : undefined}
                  className={cn(
                    'block rounded-[12px] px-3 py-2 text-sm transition-colors',
                    current ? 'bg-white/[0.07] text-ink' : 'text-mist hover:text-ink',
                  )}
                >
                  {link.label}
                </Link>
              </li>
            );
          })}
        </ul>
        <Link
          href={`/${locale}/workflow`}
          className="hidden shrink-0 rounded-[14px] bg-najem-cyan px-4 py-2 text-sm font-semibold text-night shadow-glow transition-colors hover:bg-[#3fd0ea] md:block"
        >
          ابدأ الآن
        </Link>
      </nav>
    </header>
  );
}
