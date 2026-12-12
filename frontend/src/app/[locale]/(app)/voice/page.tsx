import type { Metadata } from 'next';
import { NeuroSurface } from '@/components/neuromorphic/NeuroPrimitives';
import { VoiceStudio } from '@/components/workspace/VoiceStudio';

export const metadata: Metadata = { title: 'Voice studio' };
export const dynamic = 'force-dynamic';

export default function Page() {
  return (
    <NeuroSurface className="mx-auto w-[min(76rem,calc(100%-1.5rem))] pt-10">
      <VoiceStudio />
    </NeuroSurface>
  );
}
