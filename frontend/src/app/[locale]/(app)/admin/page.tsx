import type { Metadata } from 'next';
import { AdminGate } from '@/components/admin/AdminGate';
import { AdminDashboard } from '@/components/admin/AdminDashboard';
import { PlansPanel } from '@/components/admin/PlansPanel';
import { ProviderKeysPanel } from '@/components/admin/ProviderKeysPanel';
import { NeuroSurface } from '@/components/neuromorphic/NeuroPrimitives';
import { tr } from '@/lib/i18n';

type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  return { title: tr(locale, 'لوحة الإدارة', 'Admin panel') };
}

// Reads the session cookie on every request.
export const dynamic = 'force-dynamic';

export default async function AdminPage({ params }: Props) {
  const { locale } = await params;
  return (
    <AdminGate locale={locale}>
      <NeuroSurface className="mx-auto flex w-[min(84rem,calc(100%-1.5rem))] flex-col gap-8 pt-10">
        <AdminDashboard />
        <PlansPanel />
        <ProviderKeysPanel />
      </NeuroSurface>
    </AdminGate>
  );
}
