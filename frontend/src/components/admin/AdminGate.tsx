import type { ReactNode } from 'react';
import { ShieldAlert } from 'lucide-react';
import { NeuroCard, NeuroSurface } from '@/components/neuromorphic/NeuroPrimitives';
import { currentUser } from '@/lib/admin/session';

/**
 * Server-side gate for the admin pages (admin panel, settings, performance). The app layout
 * has already asked for a sign-in; this lets through @najemai.ae administrators only.
 */
export async function AdminGate({ children }: { children: ReactNode }) {
  const user = await currentUser();
  if (user?.role === 'admin') return <>{children}</>;
  return (
    <NeuroSurface className="mx-auto w-[min(32rem,calc(100%-1.5rem))] pt-16">
      <NeuroCard className="flex flex-col items-center gap-3 py-10 text-center">
        <ShieldAlert className="h-8 w-8 text-accent" aria-hidden />
        <h1 className="text-xl font-semibold">هذه الصفحة للمسؤولين</h1>
        <p className="max-w-sm text-sm leading-7 text-mist">
          تفتح لحسابات المسؤولين على najemai.ae فقط. سجّل الخروج ثم ادخل بحساب المسؤول.
        </p>
      </NeuroCard>
    </NeuroSurface>
  );
}
