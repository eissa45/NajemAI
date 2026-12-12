import type { Metadata } from 'next';
import { NeuroSurface } from '@/components/neuromorphic/NeuroPrimitives';
import { OutputsBox } from '@/components/workspace/OutputsBox';
import { tr } from '@/lib/i18n';

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  return { title: tr(locale, 'صندوق المخرجات', 'Outputs box') };
}

export const dynamic = 'force-dynamic';

/** Every automation result in one place, opened from the saved-workflows page or the Work menu. */
export default function OutputsPage() {
  return (
    <NeuroSurface className="mx-auto w-[min(76rem,calc(100%-1.5rem))] pt-10">
      <OutputsBox />
    </NeuroSurface>
  );
}
