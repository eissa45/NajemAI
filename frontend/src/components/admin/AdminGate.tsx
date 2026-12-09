import type { ReactNode } from 'react';
import { ShieldAlert } from 'lucide-react';
import { NeuroCard, NeuroSurface } from '@/components/neuromorphic/NeuroPrimitives';
import { currentUser } from '@/lib/admin/session';
import { tr } from '@/lib/i18n';

/**
 * Server-side gate for the admin pages (admin panel, settings, performance). The app layout
 * has already asked for a sign-in; this lets through @najemai.ae administrators only.
 * `locale` picks the language of the refusal message (Arabic when not given).
 */
export async function AdminGate({ children, locale }: { children: ReactNode; locale?: string }) {
  const user = await currentUser();
  if (user?.role === 'admin') return <>{children}</>;
  return (
    <NeuroSurface className="mx-auto w-[min(32rem,calc(100%-1.5rem))] pt-16">
      <NeuroCard className="flex flex-col items-center gap-3 py-10 text-center">
        <ShieldAlert className="h-8 w-8 text-accent" aria-hidden />
        <h1 className="text-xl font-semibold">{tr(locale, 'هذه الصفحة للمسؤولين', 'This page is for administrators')}</h1>
        <p className="max-w-sm text-sm leading-7 text-mist">
          {tr(
            locale,
            'تفتح لحسابات المسؤولين على najemai.ae فقط. سجّل الخروج ثم ادخل بحساب المسؤول.',
            'It opens only for najemai.ae administrator accounts. Sign out, then sign in with the administrator account.',
          )}
        </p>
      </NeuroCard>
    </NeuroSurface>
  );
}
