import type { Metadata } from 'next';
import Link from 'next/link';
import { AccountActions } from '@/components/account/AccountActions';
import { NeuroCard, NeuroSurface } from '@/components/neuromorphic/NeuroPrimitives';
import { currentUser } from '@/lib/admin/session';

export const metadata: Metadata = { title: 'إعدادات الحساب' };

export const dynamic = 'force-dynamic';

/** Every signed-in account's own settings. Organisation settings stay with administrators. */
export default async function AccountPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const user = await currentUser();
  if (!user) return null; // the app layout has already asked for a sign-in

  return (
    <NeuroSurface className="mx-auto flex w-[min(44rem,calc(100%-1.5rem))] flex-col gap-6 pt-10">
      <header className="max-w-2xl">
        <h1 className="text-3xl font-semibold leading-snug">إعدادات الحساب</h1>
        <p className="mt-3 text-base leading-8 text-mist">بيانات حسابك، ومحادثاتك المحفوظة على هذا الجهاز.</p>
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
            ، ومفاتيح النماذج في{' '}
            <Link href={`/${locale}/admin`} className="text-accent underline underline-offset-4 hover:no-underline">لوحة الإدارة</Link>.
          </p>
        )}
      </NeuroCard>

      <AccountActions locale={locale} />

      <p className="px-1 text-sm leading-7 text-mist">
        ما نحفظه من بياناتك وكيف تطلب حذفه في{' '}
        <Link href={`/${locale}/privacy`} className="text-accent underline underline-offset-4 hover:no-underline">سياسة الخصوصية</Link>.
      </p>
    </NeuroSurface>
  );
}
