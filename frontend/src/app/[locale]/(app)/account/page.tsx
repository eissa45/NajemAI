import type { Metadata } from 'next';
import Link from 'next/link';
import { AccountActions } from '@/components/account/AccountActions';
import { MemoryFiles } from '@/components/account/MemoryFiles';
import { NajemConnect } from '@/components/account/NajemConnect';
import { ZohoBooksConnect } from '@/components/account/ZohoBooksConnect';
import { FoodicsConnect } from '@/components/account/FoodicsConnect';
import { WeeklyReport } from '@/components/account/WeeklyReport';
import { DailyClosing } from '@/components/account/DailyClosing';
import { Payroll } from '@/components/account/Payroll';
import { ContactChannels } from '@/components/account/ContactChannels';
import { DeleteAccount } from '@/components/account/DeleteAccount';
import { PlanPicker } from '@/components/account/PlanPicker';
import { TeamMembers } from '@/components/account/TeamMembers';
import { NeuroCard, NeuroSurface } from '@/components/neuromorphic/NeuroPrimitives';
import { currentUser } from '@/lib/admin/session';
import { tr } from '@/lib/i18n';
import { accountOf, activePlans } from '@/lib/plans';

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  return { title: tr(locale, 'الإعدادات', 'Settings') };
}

export const dynamic = 'force-dynamic';

/** Every signed-in account's own settings. Organisation settings stay with administrators. */
export default async function AccountPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const user = await currentUser();
  if (!user) return null; // the app layout has already asked for a sign-in
  const [account, plans] = await Promise.all([accountOf(user.id), activePlans()]);

  return (
    <NeuroSurface className="mx-auto flex w-[min(52rem,calc(100%-1.5rem))] flex-col gap-6 pt-10">
      <header className="max-w-2xl">
        <h1 className="text-3xl font-semibold leading-snug">{tr(locale, 'الإعدادات', 'Settings')}</h1>
        <p className="mt-3 text-base leading-8 text-mist">{tr(locale, 'حسابك وبيانات التواصل وباقتك.', 'Your account, contact details and plan.')}</p>
      </header>

      <NeuroCard className="flex flex-col gap-4">
        <h2 className="text-lg font-semibold">{tr(locale, 'حسابك', 'Your account')}</h2>
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-6 gap-y-3 text-sm">
          <dt className="text-mist">{tr(locale, 'الاسم', 'Name')}</dt>
          <dd className="truncate text-ink">{user.name}</dd>
          <dt className="text-mist">{tr(locale, 'البريد الإلكتروني', 'Email')}</dt>
          <dd className="truncate text-ink" dir="ltr">{user.email}</dd>
          <dt className="text-mist">{tr(locale, 'نوع الحساب', 'Account type')}</dt>
          <dd className="text-ink">{user.role === 'admin' ? tr(locale, 'مسؤول', 'Administrator') : tr(locale, 'مستخدم', 'User')}</dd>
        </dl>
        {user.role === 'admin' && (locale === 'en' ? (
          <p className="text-sm leading-7 text-mist">
            Your organisation&apos;s details and files are in{' '}
            <Link href={`/${locale}/settings`} className="text-accent underline underline-offset-4 hover:no-underline">Organisation settings</Link>
            ; plans, payments and model keys are in the{' '}
            <Link href={`/${locale}/admin`} className="text-accent underline underline-offset-4 hover:no-underline">admin panel</Link>.
          </p>
        ) : (
          <p className="text-sm leading-7 text-mist">
            بيانات المنشأة وملفاتها في{' '}
            <Link href={`/${locale}/settings`} className="text-accent underline underline-offset-4 hover:no-underline">إعدادات المنشأة</Link>
            ، والباقات والمدفوعات ومفاتيح النماذج في{' '}
            <Link href={`/${locale}/admin`} className="text-accent underline underline-offset-4 hover:no-underline">لوحة الإدارة</Link>.
          </p>
        ))}
      </NeuroCard>

      <ContactChannels initial={account} />
      <NajemConnect locale={locale} />
      {user.role !== 'admin' && <ZohoBooksConnect locale={locale} />}
      {user.role !== 'admin' && <FoodicsConnect locale={locale} />}
      {user.role !== 'admin' && <DailyClosing />}
      {user.role !== 'admin' && <WeeklyReport />}
      {user.role !== 'admin' && <Payroll />}
      <PlanPicker plans={plans} initial={account} payments={account?.payments_enabled ?? false} locale={locale} />
      {user.role !== 'admin' && <TeamMembers />}
      {user.role !== 'admin' && <MemoryFiles />}
      <AccountActions locale={locale} />
      <DeleteAccount email={user.email} locale={locale} admin={user.role === 'admin'} />

      <p className="px-1 text-sm leading-7 text-mist">
        {tr(locale, 'ما نحفظه من بياناتك وكيف يُحذف في', 'What we keep of your data, and how it is deleted, is in our')}{' '}
        <Link href={`/${locale}/privacy`} className="text-accent underline underline-offset-4 hover:no-underline">{tr(locale, 'سياسة الخصوصية', 'privacy policy')}</Link>.
      </p>
    </NeuroSurface>
  );
}
