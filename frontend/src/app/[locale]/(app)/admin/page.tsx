import type { Metadata } from 'next';
import { AdminGate } from '@/components/admin/AdminGate';
import { AdminDashboard } from '@/components/admin/AdminDashboard';
import { PlansPanel } from '@/components/admin/PlansPanel';
import { ProviderKeysPanel } from '@/components/admin/ProviderKeysPanel';
import { NeuroSurface } from '@/components/neuromorphic/NeuroPrimitives';

export const metadata: Metadata = { title: 'لوحة الإدارة' };

// Reads the session cookie on every request.
export const dynamic = 'force-dynamic';

export default function AdminPage() {
  return (
    <AdminGate>
      <NeuroSurface className="mx-auto flex w-[min(84rem,calc(100%-1.5rem))] flex-col gap-8 pt-10">
        <AdminDashboard />
        <PlansPanel />
        <ProviderKeysPanel />
      </NeuroSurface>
    </AdminGate>
  );
}
