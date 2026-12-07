import type { Metadata } from 'next';
import { ShieldOff } from 'lucide-react';
import { AdminDashboard } from '@/components/admin/AdminDashboard';
import { AdminLogin } from '@/components/admin/AdminLogin';
import { NeuroCard, NeuroSurface } from '@/components/neuromorphic/NeuroPrimitives';
import { adminConfigured, isAdmin } from '@/lib/admin/session';

export const metadata: Metadata = { title: 'لوحة الإدارة' };

// Reads the session cookie on every request.
export const dynamic = 'force-dynamic';

export default async function AdminPage() {
  if (!adminConfigured()) {
    return (
      <NeuroSurface className="mx-auto w-[min(32rem,calc(100%-1.5rem))] pt-16">
        <NeuroCard className="flex flex-col items-center gap-3 py-10 text-center">
          <ShieldOff className="h-8 w-8 text-mist" aria-hidden />
          <h1 className="text-xl font-semibold">لوحة الإدارة غير مفعّلة</h1>
          <p className="max-w-sm text-sm leading-7 text-mist">تُفعَّل بعد ضبط كلمة مرور الإدارة على الخادم.</p>
        </NeuroCard>
      </NeuroSurface>
    );
  }

  if (!(await isAdmin())) return <AdminLogin />;

  return (
    <NeuroSurface className="mx-auto w-[min(84rem,calc(100%-1.5rem))] pt-10">
      <AdminDashboard />
    </NeuroSurface>
  );
}
