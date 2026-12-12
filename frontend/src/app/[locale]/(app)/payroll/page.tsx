import type { Metadata } from 'next';
import { Payroll } from '@/components/account/Payroll';
import { NeuroCard, NeuroSurface } from '@/components/neuromorphic/NeuroPrimitives';
import { currentUser } from '@/lib/admin/session';
import { tr } from '@/lib/i18n';
import { payrollAllowed } from '@/lib/payroll/access';

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  return { title: tr(locale, 'الرواتب وحماية الأجور', 'Payroll and WPS') };
}

export const dynamic = 'force-dynamic';

/**
 * Payroll and the Wage Protection System, on its own page from the Work menu. Payroll is the
 * plan holder's; a team member sees it only when the holder gave them the payroll task.
 */
export default async function PayrollPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const user = await currentUser();
  if (!user) return null; // the app layout has already asked for a sign-in

  const refusal =
    user.role === 'admin'
      ? tr(locale, 'الرواتب لأصحاب المنشآت، وليست لحساب المسؤول.', 'Payroll is for business owners, not the administrator account.')
      : !(await payrollAllowed(user))
        ? tr(
            locale,
            'خدمة الرواتب خاصة بصاحب الحساب. إن احتجت إليها فاطلب منه أن يمنحك مهمة الرواتب من قسم المستخدمين في الإعدادات.',
            'Payroll belongs to the account owner. If you need it, ask the owner to give you the payroll task under Users in Settings.',
          )
        : null;

  return (
    <NeuroSurface className="mx-auto flex w-[min(52rem,calc(100%-1.5rem))] flex-col gap-6 pt-10">
      {refusal ? (
        <NeuroCard>
          <p className="text-sm leading-7 text-mist">{refusal}</p>
        </NeuroCard>
      ) : (
        <Payroll />
      )}
    </NeuroSurface>
  );
}
