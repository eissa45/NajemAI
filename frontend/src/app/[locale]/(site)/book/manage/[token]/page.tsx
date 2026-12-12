import type { Metadata } from 'next';
import { NeuroSurface } from '@/components/neuromorphic/NeuroPrimitives';
import { ManageBooking } from '@/components/workspace/PublicBooking';

export const metadata: Metadata = { title: 'Your booking', robots: { index: false, follow: false } };

export default async function Page({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return (
    <div className="pb-16">
      <NeuroSurface className="mx-auto w-[min(60rem,calc(100%-1.5rem))] pt-24">
        <ManageBooking token={token} />
      </NeuroSurface>
    </div>
  );
}
