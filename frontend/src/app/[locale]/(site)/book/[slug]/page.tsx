import type { Metadata } from 'next';
import { NeuroSurface } from '@/components/neuromorphic/NeuroPrimitives';
import { PublicBooking } from '@/components/workspace/PublicBooking';

export const metadata: Metadata = { title: 'Book a meeting', robots: { index: false, follow: false } };

export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return (
    <div className="pb-16">
      <NeuroSurface className="mx-auto w-[min(60rem,calc(100%-1.5rem))] pt-24">
        <PublicBooking slug={slug} />
      </NeuroSurface>
    </div>
  );
}
