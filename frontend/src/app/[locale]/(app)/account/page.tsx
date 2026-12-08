import type { Metadata } from 'next';
import Link from 'next/link';
import { AccountActions } from '@/components/account/AccountActions';
import { MemoryFiles } from '@/components/account/MemoryFiles';
import { ContactChannels } from '@/components/account/ContactChannels';
import { DeleteAccount } from '@/components/account/DeleteAccount';
import { PlanPicker } from '@/components/account/PlanPicker';
import { SavedWorkflows } from '@/components/account/SavedWorkflows';
import { TeamMembers } from '@/components/account/TeamMembers';
import { NeuroCard, NeuroSurface } from '@/components/neuromorphic/NeuroPrimitives';
import { currentUser } from '@/lib/admin/session';
import { accountOf, activePlans } from '@/lib/plans';

export const metadata: Metadata = { title: 'الإعدادات' };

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
        <h1 className="text-3xl font-semibold leading-snug">الإعدادات</h1>
        <p className="mt-3 text-base leading-8 text-mist">حسابك وبيانات التواصل، وباقتك، وسير العمل الذي حفظته.</p>
      </header>

      <NeuroCard className="flex flex-col gap-4">
        <h2 className="text-lg font-semibold">حسابك</h2>
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-6 gap-y-3 text-sm">
          <dt className="text-mist">الاسم</dt>
          <dd className="truncate text-ink">{user.name}</dd>
          <dt className="text-mist">البريد الإلكتروني</dt>
          <dd className="truncate text-ink" dir="ltr">{user.email}</dd>
          <dt className="text-mist">نوع الحساب</dt>
          <dd className="text-ink">{user.role === 'admin' ? 'مسؤول' : 'مستخدم'}</dd>
        </dl>
        {user.role === 'admin' && (
          <p className="text-sm leading-7 text-mist">
            بيانات المنشأة وملفاتها في{' '}
            <Link href={`/${locale}/settings`} className="text-accent underline underline-offset-4 hover:no-underline">إعدادات المنشأة</Link>
            ، والباقات والمدفوعات ومفاتيح النماذج في{' '}
            <Link href={`/${locale}/admin`} className="text-accent underline underline-offset-4 hover:no-underline">لوحة الإدارة</Link>.
          </p>
        )}
      </NeuroCard>

      <ContactChannels initial={account} />
      <SavedWorkflows locale={locale} />
      <PlanPicker plans={plans} initial={account} payments={account?.payments_enabled ?? false} locale={locale} />
      {user.role !== 'admin' && <TeamMembers />}
      {user.role !== 'admin' && <MemoryFiles />}
      <AccountActions locale={locale} />
      <DeleteAccount email={user.email} locale={locale} admin={user.role === 'admin'} />

      <p className="px-1 text-sm leading-7 text-mist">
        ما نحفظه من بياناتك وكيف يُحذف في{' '}
        <Link href={`/${locale}/privacy`} className="text-accent underline underline-offset-4 hover:no-underline">سياسة الخصوصية</Link>.
      </p>
    </NeuroSurface>
  );
}
