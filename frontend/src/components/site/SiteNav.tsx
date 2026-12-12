import Link from 'next/link';
import { NajemBrandMark } from '@/components/branding/NajemBrandMark';
import { siteCopy, siteLocale } from '@/lib/landing/site';

/** The website's floating glass bar. The app's own menu is inside the app, not here. */
export function SiteNav({ locale }: { locale: string }) {
  const site = siteLocale(locale);
  const t = siteCopy(site).nav;
  const links = [
    // The sections of the homepage (najemai.ae), which replaced the old site pages.
    { href: `/${site}#journey`, label: site === 'en' ? 'How it works' : 'كيف يعمل' },
    { href: `/${site}#companies`, label: site === 'en' ? 'Agents' : 'الوكلاء' },
    { href: `/${site}#privacy`, label: site === 'en' ? 'Privacy' : 'الخصوصية' },
    { href: `/${site}#plans`, label: t.plans },
  ];

  return (
    <header className="sticky top-3 z-40 mx-auto mt-3 w-[min(72rem,calc(100%-1.5rem))]">
      <nav aria-label={t.label} className="flex items-center gap-2 rounded-[20px] bg-abyss/75 p-2 ps-3 shadow-raised backdrop-blur-xl sm:gap-4">
        <Link href={`/${site}`} className="shrink-0 rounded-[14px] py-1" aria-label={t.home}>
          <NajemBrandMark height={34} />
        </Link>
        <ul className="hidden min-w-0 flex-1 items-center justify-center gap-1 md:flex">
          {links.map(link => (
            <li key={link.href}>
              <Link href={link.href} className="block rounded-[12px] px-3 py-2 text-sm text-mist transition-colors hover:text-ink">
                {link.label}
              </Link>
            </li>
          ))}
        </ul>
        <a
          href={`/${t.other.lang}`}
          lang={t.other.lang}
          hrefLang={t.other.lang}
          title={t.other.title}
          className="ms-auto shrink-0 rounded-[12px] px-3 py-2 text-sm text-mist transition-colors hover:text-ink"
        >
          {t.other.label}
        </a>
        <Link
          href={`/${site}/chat`}
          className="shrink-0 rounded-[14px] bg-accent px-4 py-2 text-sm font-semibold text-night shadow-glow transition-colors hover:bg-accent-hover active:bg-accent-press"
        >
          {t.enter}
        </Link>
      </nav>
    </header>
  );
}
