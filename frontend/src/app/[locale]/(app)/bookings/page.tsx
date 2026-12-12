import type { Metadata } from 'next';
import { NeuroSurface } from '@/components/neuromorphic/NeuroPrimitives';
import { BookingsApp } from '@/components/workspace/BookingsApp';

export const metadata: Metadata = { title: 'Bookings' };
export const dynamic = 'force-dynamic';

export default function Page() {
  return (
    <NeuroSurface className="mx-auto w-[min(76rem,calc(100%-1.5rem))] pt-10">
      <BookingsApp />
    </NeuroSurface>
  );
}
