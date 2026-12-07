import type { Metadata } from 'next';
import { NeuroSurface } from '@/components/neuromorphic/NeuroPrimitives';
import { WorkflowSynthesizer } from '@/components/workflow/WorkflowSynthesizer';
import { AGENTS_CATALOG, COMPANIES } from '@/lib/agents/catalog';

export const metadata: Metadata = { title: 'منشئ سير العمل الذكي' };

export default function WorkflowPage() {
  return (
    <NeuroSurface className="mx-auto w-[min(80rem,calc(100%-1.5rem))] pt-10">
      <header className="mb-8 max-w-3xl">
        <h1 className="text-balance text-3xl font-semibold leading-snug sm:text-4xl">منشئ سير العمل الذكي</h1>
        <p className="mt-3 text-base leading-8 text-mist">صِف ما تريد أتمتته، ويختار نجم الوكلاء المناسبين من {AGENTS_CATALOG.length} وكيلاً في {COMPANIES.length} شركات ويبني المسار خطوة بخطوة.</p>
      </header>
      <WorkflowSynthesizer />
    </NeuroSurface>
  );
}
