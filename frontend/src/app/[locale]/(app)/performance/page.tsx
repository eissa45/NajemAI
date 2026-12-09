import type { Metadata } from 'next';
import { AdminGate } from '@/components/admin/AdminGate';
import { NeuroSurface } from '@/components/neuromorphic/NeuroPrimitives';
import { PerformanceDashboard } from '@/components/performance/PerformanceDashboard';
import { tr } from '@/lib/i18n';

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  return { title: tr(locale, 'لوحة الأداء', 'Performance') };
}

export const dynamic = 'force-dynamic';

export default async function PerformancePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  return (
    <AdminGate locale={locale}>
      <NeuroSurface className="mx-auto w-[min(78rem,calc(100%-1.5rem))] pt-10">
        <PerformanceDashboard />
      </NeuroSurface>
    </AdminGate>
  );
}
