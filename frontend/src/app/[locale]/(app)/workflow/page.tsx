import type { Metadata } from 'next';
import { NeuroSurface } from '@/components/neuromorphic/NeuroPrimitives';
import { WorkflowSynthesizer } from '@/components/workflow/WorkflowSynthesizer';
import { AGENTS_CATALOG, COMPANIES } from '@/lib/agents/catalog';
import { tr } from '@/lib/i18n';

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  return { title: tr(locale, 'منشئ سير العمل الذكي', 'Smart workflow builder') };
}

export default async function WorkflowPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  return (
    <NeuroSurface className="mx-auto w-[min(80rem,calc(100%-1.5rem))] pt-10">
      <header className="mb-8 max-w-3xl">
        <h1 className="text-balance text-3xl font-semibold leading-snug sm:text-4xl">{tr(locale, 'منشئ سير العمل الذكي', 'Smart workflow builder')}</h1>
        <p className="mt-3 text-base leading-8 text-mist">
          {locale === 'en'
            ? `Describe what you want to automate. Najem picks the right agents from ${AGENTS_CATALOG.length} agents in ${COMPANIES.length} companies and builds the workflow step by step.`
            : <>صِف ما تريد أتمتته، ويختار نجم الوكلاء المناسبين من {AGENTS_CATALOG.length} وكيلاً في {COMPANIES.length} شركات ويبني المسار خطوة بخطوة.</>}
        </p>
      </header>
      <WorkflowSynthesizer />
    </NeuroSurface>
  );
}
