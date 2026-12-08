import Link from 'next/link';
import { NajemBrandMark } from '@/components/branding/NajemBrandMark';

const LINKS = [
  { href: '#what', label: 'ما يفعله نجم' },
  { href: '#outputs', label: 'ما يسلّمه لفريقك' },
  { href: '#how', label: 'كيف يعمل' },
  { href: '/plans', label: 'الباقات' },
];

/** The website's floating glass bar. The app's own menu is inside the app, not here. */
export function SiteNav({ locale }: { locale: string }) {
  return (
    <header className="sticky top-3 z-40 mx-auto mt-3 w-[min(72rem,calc(100%-1.5rem))]">
      <nav aria-label="التنقل في الموقع" className="flex items-center gap-2 rounded-[20px] bg-abyss/75 p-2 ps-3 shadow-raised backdrop-blur-xl sm:gap-4">
        <Link href={`/${locale}`} className="shrink-0 rounded-[14px] py-1" aria-label="نجم للذكاء الاصطناعي — الرئيسية">
          <NajemBrandMark height={34} />
        </Link>
        <ul className="hidden min-w-0 flex-1 items-center justify-center gap-1 md:flex">
          {LINKS.map(link => (
            <li key={link.href}>
              <a href={`/${locale}${link.href}`} className="block rounded-[12px] px-3 py-2 text-sm text-mist transition-colors hover:text-ink">
                {link.label}
              </a>
            </li>
          ))}
        </ul>
        <Link
          href={`/${locale}/chat`}
          className="ms-auto shrink-0 rounded-[14px] bg-accent px-4 py-2 text-sm font-semibold text-night shadow-glow transition-colors hover:bg-accent-hover active:bg-accent-press"
        >
          ادخل التطبيق
        </Link>
      </nav>
    </header>
  );
}
