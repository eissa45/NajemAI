'use client';

import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState, type ComponentType } from 'react';
import {
  AudioLines,
  BarChart3,
  Bell,
  BookOpen,
  Bot,
  PackageOpen,
  CalendarDays,
  KanbanSquare,
  Mic,
  Building2,
  Clapperboard,
  ImageIcon,
  FileSearch,
  FileText,
  LogOut,
  Home,
  ListChecks,
  Menu,
  MessagesSquare,
  Plus,
  Presentation,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  Workflow,
  X,
} from 'lucide-react';
import { NajemBrandMark } from '@/components/branding/NajemBrandMark';
import { LanguageSwitch } from '@/components/site/LanguageSwitch';
import { ThemeToggle } from '@/components/site/Theme';
import { tr } from '@/lib/i18n';
import { Pulse } from '@/components/ui/Pulse';
import type { SessionUser } from '@/lib/admin/sessionToken';
import { cn } from '@/lib/utils';

type Section = 'chat' | 'work';

interface Item {
  href: string;
  /** Arabic, English. */
  label: [string, string];
  icon: ComponentType<{ className?: string }>;
  /** Highlighted entry (the bot itself). */
  star?: boolean;
  /** Matches when the path starts with href and, if given, the `mode` query equals this. */
  mode?: string | null;
  /** Shown to @najemai.ae administrators only. */
  admin?: boolean;
}

const CHAT: Item[] = [
  { href: '/chat?bot=1', label: ['نجم بوت', 'Najem Bot'], icon: Sparkles, star: true, mode: null },
  { href: '/chat?new=1', label: ['محادثة جديدة', 'New chat'], icon: Plus },
  { href: '/chat?mode=slides', label: ['الشرائح', 'Slides'], icon: Presentation, mode: 'slides' },
  { href: '/chat?mode=documents', label: ['المستندات', 'Documents'], icon: FileText, mode: 'documents' },
  { href: '/chat?mode=search', label: ['البحث', 'Search'], icon: Search, mode: 'search' },
  { href: '/image', label: ['Image', 'Image'], icon: ImageIcon },
  { href: '/video', label: ['Video', 'Video'], icon: Clapperboard },
  { href: '/performance', label: ['لوحة الأداء', 'Performance'], icon: BarChart3, admin: true },
];

const WORK: Item[] = [
  { href: '/chat', label: ['الرئيسية', 'Home'], icon: Home, mode: null },
  { href: '/image', label: ['Image', 'Image'], icon: ImageIcon },
  { href: '/video', label: ['Video', 'Video'], icon: Clapperboard },
  { href: '/inbox', label: ['التنبيهات', 'Notifications'], icon: Bell },
  { href: '/docs', label: ['المستندات والمعرفة', 'Documents'], icon: BookOpen },
  { href: '/projects', label: ['المشاريع والمهام', 'Projects'], icon: KanbanSquare },
  { href: '/bookings', label: ['الحجوزات', 'Bookings'], icon: CalendarDays },
  { href: '/recordings', label: ['التسجيل والتفريغ', 'Recordings'], icon: Mic },
  { href: '/voice', label: ['استوديو الصوت', 'Voice studio'], icon: AudioLines },
  { href: '/automations', label: ['الأتمتة والوكلاء', 'Automations'], icon: Bot },
  { href: '/workflow', label: ['منشئ الأتمتة', 'Automation builder'], icon: Workflow },
  { href: '/saved-workflows', label: ['سير العمل المحفوظ', 'Saved workflows'], icon: ListChecks },
  { href: '/outputs', label: ['صندوق المخرجات', 'Outputs box'], icon: PackageOpen },
  { href: '/invoices/audit', label: ['تدقيق الفواتير', 'Invoice audit'], icon: FileSearch },
  { href: '/performance', label: ['لوحة الأداء', 'Performance'], icon: BarChart3, admin: true },
  { href: '/settings', label: ['إعدادات المنشأة', 'Company settings'], icon: Building2, admin: true },
];

/** Always under the menu, whichever section is open: account settings for everyone, the admin panel for administrators. */
const ACCOUNT: Item[] = [
  { href: '/account', label: ['الإعدادات', 'Settings'], icon: Settings },
  { href: '/admin', label: ['لوحة الإدارة', 'Admin panel'], icon: ShieldCheck, admin: true },
];

const SECTION_LABEL: Record<Section, string> = { chat: 'Chat', work: 'Work' };

/**
 * Side navigation in two sections. Chat holds the bot and its modes; Work holds the
 * automation builder and every other section. The performance dashboard sits in both.
 * Fixed at the start edge on large screens, a drawer on phones.
 */
export function AppSidebar({ locale, user }: { locale: string; user: SessionUser }) {
  return (
    <Suspense fallback={<SidebarView locale={locale} user={user} mode={null} />}>
      <WithMode locale={locale} user={user} />
    </Suspense>
  );
}

function WithMode({ locale, user }: { locale: string; user: SessionUser }) {
  return <SidebarView locale={locale} user={user} mode={useSearchParams().get('mode')} />;
}

function SidebarView({ locale, user, mode }: { locale: string; user: SessionUser; mode: string | null }) {
  const pathname = usePathname();
  const inChat = pathname.startsWith(`/${locale}/chat`);
  const [section, setSection] = useState<Section>(inChat ? 'chat' : 'work');
  const [open, setOpen] = useState(false);
  const t = (ar: string, en: string) => tr(locale, ar, en);

  useEffect(() => {
    if (inChat) setSection('chat');
    setOpen(false);
  }, [pathname, inChat]);

  useEffect(() => {
    if (!open) return;
    const close = (event: KeyboardEvent) => event.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [open]);

  const isCurrent = (item: Item) => {
    const [path] = item.href.split('?');
    const href = `/${locale}${path}`;
    if (item.href === '') return pathname === href;
    if (!pathname.startsWith(href)) return false;
    if (item.mode === undefined) return !item.href.includes('?');
    return mode === item.mode;
  };

  const allowed = (item: Item) => !item.admin || user.role === 'admin';
  const items = (section === 'chat' ? CHAT : WORK).filter(allowed);
  const accountItems = ACCOUNT.filter(allowed);

  const renderItem = (item: Item) => {
    const current = isCurrent(item);
    const Icon = item.icon;
    return (
      <li key={item.href + item.label[1]}>
        <Link
          href={`/${locale}${item.href}`}
          aria-current={current ? 'page' : undefined}
          className={cn(
            'flex items-center gap-3 rounded-[12px] px-3 py-2.5 text-sm transition-colors',
            current ? 'bg-brand-deep/25 text-ink shadow-[inset_0_0_0_1px_rgb(200_165_106/0.28)]' : 'text-mist hover:bg-tint/[0.04] hover:text-ink',
            item.star && 'font-semibold',
          )}
        >
          <Icon className={cn('h-[18px] w-[18px] shrink-0', item.star ? 'text-accent' : current ? 'text-ink' : 'text-mist')} />
          <span className="min-w-0 flex-1 truncate">{t(...item.label)}</span>
          {current && <Pulse className="bg-accent text-accent" />}
        </Link>
      </li>
    );
  };

  async function signOut() {
    await fetch('/api/auth/session', { method: 'DELETE' }).catch(() => null);
    // Chats are kept in this browser, not per account (components/chat/NajemChat.tsx).
    localStorage.removeItem('najem-chats-v1');
    window.location.assign(`/${locale}`);
  }

  const panel = (
    <nav aria-label={t('التنقل الرئيسي', 'Main navigation')} className="flex h-full flex-col gap-4 p-3">
      <Link href={`/${locale}/chat`} className="self-start rounded-[14px] px-1 py-1" aria-label={t('نجم للذكاء الاصطناعي — الصفحة الرئيسية للتطبيق', 'Najem AI — app home')}>
        <NajemBrandMark height={30} priority />
      </Link>

      <div role="tablist" aria-label={t('أقسام القائمة', 'Menu sections')} className="grid grid-cols-2 gap-1 rounded-[14px] p-1 shadow-well">
        {(['chat', 'work'] as Section[]).map(key => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={section === key}
            onClick={() => setSection(key)}
            className={cn(
              'flex items-center justify-center gap-2 rounded-[10px] py-2 text-sm font-medium transition-colors',
              section === key ? 'bg-brand-royal/80 text-brand-ivory shadow-violet' : 'text-mist hover:text-ink',
            )}
          >
            {key === 'chat' ? <MessagesSquare className="h-4 w-4" aria-hidden /> : <Workflow className="h-4 w-4" aria-hidden />}
            <span dir="ltr">{SECTION_LABEL[key]}</span>
          </button>
        ))}
      </div>

      <ul role="tabpanel" aria-label={SECTION_LABEL[section]} className="flex flex-col gap-1">
        {items.map(renderItem)}
      </ul>

      <ul aria-label={t('الحساب', 'Account')} className="mt-auto flex flex-col gap-1 border-t border-tint/10 pt-3">
        {accountItems.map(renderItem)}
      </ul>

      <div className="flex items-center justify-between gap-2 px-1">
        <LanguageSwitch />
        <ThemeToggle />
      </div>

      <div className="flex items-center gap-3 rounded-[14px] p-2.5 shadow-well">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand-royal font-display text-sm text-[#D9BC86]" aria-hidden>
          {(user.name || user.email).trim().charAt(0).toUpperCase()}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm text-ink">{user.name}</span>
          <span className="block truncate text-[11px] text-mist" dir="ltr">{user.role === 'admin' ? 'Admin · ' : ''}{user.email}</span>
        </span>
        <button type="button" onClick={signOut} className="shrink-0 rounded-[10px] p-2 text-mist transition-colors hover:bg-tint/[0.06] hover:text-ink" title={t('تسجيل الخروج', 'Sign out')}>
          <LogOut className="h-4 w-4" aria-hidden />
          <span className="sr-only">{t('تسجيل الخروج', 'Sign out')}</span>
        </button>
      </div>

      <p className="flex items-start gap-2 px-3 text-xs leading-6 text-mist"><span className="mt-2"><Pulse className="bg-company-real_estate text-company-real_estate" /></span>{t('بياناتك تُخفى قبل أن تصل إلى أي نموذج خارجي.', 'Your data is masked before it reaches any outside model.')}</p>
    </nav>
  );

  return (
    <>
      {/* Phone bar */}
      <header className="sticky top-0 z-40 flex items-center justify-between gap-3 bg-night/80 px-3 py-2 backdrop-blur-xl lg:hidden">
        <Link href={`/${locale}/chat`} className="rounded-[12px] px-1 py-1" aria-label={t('نجم للذكاء الاصطناعي — الصفحة الرئيسية للتطبيق', 'Najem AI — app home')}>
          <NajemBrandMark height={26} />
        </Link>
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-expanded={open}
          aria-controls="app-drawer"
          className="flex h-10 w-10 items-center justify-center rounded-[12px] text-ink shadow-raised-sm"
        >
          <Menu className="h-5 w-5" aria-hidden />
          <span className="sr-only">{t('القائمة', 'Menu')}</span>
        </button>
      </header>

      {/* Desktop rail */}
      <aside className="fixed inset-y-3 start-3 z-40 hidden w-60 overflow-y-auto rounded-[22px] bg-night/80 shadow-raised backdrop-blur-xl lg:block">
        {panel}
      </aside>

      {/* Phone drawer */}
      {open && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <button type="button" aria-label={t('إغلاق القائمة', 'Close menu')} className="absolute inset-0 bg-black/60" onClick={() => setOpen(false)} />
          <aside id="app-drawer" className="absolute inset-y-0 start-0 w-[min(18rem,85vw)] overflow-y-auto bg-night shadow-raised">
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="absolute end-3 top-3 flex h-9 w-9 items-center justify-center rounded-[10px] text-mist hover:text-ink"
            >
              <X className="h-5 w-5" aria-hidden />
              <span className="sr-only">{t('إغلاق', 'Close')}</span>
            </button>
            {panel}
          </aside>
        </div>
      )}
    </>
  );
}
