import type { Metadata } from 'next';
import { NeuroSurface } from '@/components/neuromorphic/NeuroPrimitives';
import { MediaStudio } from '@/components/media/MediaStudio';

export const metadata: Metadata = { title: 'Image' };
export const dynamic = 'force-dynamic';

export default function ImagePage() {
  return (
    <NeuroSurface className="mx-auto w-[min(64rem,calc(100%-1.5rem))] pt-10">
      <MediaStudio kind="image" />
    </NeuroSurface>
  );
}
