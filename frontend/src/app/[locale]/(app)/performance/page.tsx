import type { Metadata } from 'next';
import { AdminGate } from '@/components/admin/AdminGate';
import { NeuroSurface } from '@/components/neuromorphic/NeuroPrimitives';
import { PerformanceDashboard } from '@/components/performance/PerformanceDashboard';

export const metadata: Metadata = { title: 'لوحة الأداء' };

export const dynamic = 'force-dynamic';

export default function PerformancePage() {
  return (
    <AdminGate>
      <NeuroSurface className="mx-auto w-[min(78rem,calc(100%-1.5rem))] pt-10">
        <PerformanceDashboard />
      </NeuroSurface>
    </AdminGate>
  );
}
