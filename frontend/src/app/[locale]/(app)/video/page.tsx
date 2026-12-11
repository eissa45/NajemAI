import type { Metadata } from 'next';
import { NeuroSurface } from '@/components/neuromorphic/NeuroPrimitives';
import { MediaStudio } from '@/components/media/MediaStudio';

export const metadata: Metadata = { title: 'Video' };
export const dynamic = 'force-dynamic';

export default async function VideoPage({ searchParams }: { searchParams: Promise<{ from?: string }> }) {
  const { from } = await searchParams;
  return (
    <NeuroSurface className="mx-auto w-[min(64rem,calc(100%-1.5rem))] pt-10">
      <MediaStudio kind="video" fromJob={typeof from === 'string' && /^[0-9a-f-]{36}$/i.test(from) ? from : null} />
    </NeuroSurface>
  );
}
