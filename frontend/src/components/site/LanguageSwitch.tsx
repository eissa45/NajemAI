'use client';

import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { useLocale } from '@/lib/useT';
import { cn } from '@/lib/utils';

/** Opens the same page in the other language: /ar/… ↔ /en/…, keeping the query. */
export function LanguageSwitch({ className }: { className?: string }) {
  const locale = useLocale();
  const pathname = usePathname() ?? '/';
  const query = useSearchParams()?.toString();
  const other = locale === 'en' ? 'ar' : 'en';
  const rest = pathname.replace(/^\/(ar|en)(?=\/|$)/, '');
  const href = `/${other}${rest}${query ? `?${query}` : ''}`;

  return (
    <Link
      href={href}
      lang={other}
      hrefLang={other}
      title={other === 'en' ? 'English version' : 'النسخة العربية'}
      className={cn('shrink-0 rounded-[10px] px-2 py-1.5 text-xs font-medium text-mist transition-colors hover:bg-tint/[0.06] hover:text-ink', className)}
    >
      {other === 'en' ? 'English' : 'العربية'}
    </Link>
  );
}
