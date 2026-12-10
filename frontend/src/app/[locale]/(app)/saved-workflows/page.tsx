import type { Metadata } from 'next';
import { SavedWorkflows } from '@/components/account/SavedWorkflows';
import { NeuroSurface } from '@/components/neuromorphic/NeuroPrimitives';
import { currentUser } from '@/lib/admin/session';
import { tr } from '@/lib/i18n';

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  return { title: tr(locale, 'سير العمل المحفوظ', 'Saved workflows') };
}

export const dynamic = 'force-dynamic';

/** The account's saved automations, on their own page in the Work menu. */
export default async function SavedWorkflowsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!(await currentUser())) return null; // the app layout has already asked for a sign-in
  return (
    <NeuroSurface className="mx-auto flex w-[min(52rem,calc(100%-1.5rem))] flex-col gap-6 pt-10">
      <header className="max-w-2xl">
        <h1 className="text-3xl font-semibold leading-snug">{tr(locale, 'سير العمل المحفوظ', 'Saved workflows')}</h1>
        <p className="mt-3 text-base leading-8 text-mist">{tr(locale, 'شغّل ما حفظته، أو جدوِله، أو عدّله، أو احذفه.', 'Run, schedule, edit or delete the workflows you saved.')}</p>
      </header>
      <SavedWorkflows locale={locale} />
    </NeuroSurface>
  );
}
