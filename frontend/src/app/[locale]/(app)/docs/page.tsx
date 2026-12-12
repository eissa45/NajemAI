import type { Metadata } from 'next';
import { NeuroSurface } from '@/components/neuromorphic/NeuroPrimitives';
import { DocsApp } from '@/components/workspace/DocsApp';

export const metadata: Metadata = { title: 'Documents' };
export const dynamic = 'force-dynamic';

export default async function Page({ searchParams }: { searchParams: Promise<{ doc?: string }> }) {
  const { doc } = await searchParams;
  return (
    <NeuroSurface className="mx-auto w-[min(76rem,calc(100%-1.5rem))] pt-10">
      <DocsApp initial={doc && /^[0-9a-f-]{36}$/.test(doc) ? doc : null} />
    </NeuroSurface>
  );
}
