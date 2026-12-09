import type { Metadata } from 'next';
import { AdminGate } from '@/components/admin/AdminGate';
import { NeuroSurface } from '@/components/neuromorphic/NeuroPrimitives';
import { SettingsForm } from '@/components/settings/SettingsForm';
import { tr } from '@/lib/i18n';

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  return { title: tr(locale, 'الإعدادات', 'Settings') };
}

export const dynamic = 'force-dynamic';

export default async function SettingsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  return (
    <AdminGate locale={locale}>
      <NeuroSurface className="mx-auto w-[min(60rem,calc(100%-1.5rem))] pt-10">
        <header className="mb-8 max-w-2xl">
          <h1 className="text-3xl font-semibold leading-snug">{tr(locale, 'الإعدادات', 'Settings')}</h1>
          <p className="mt-3 text-base leading-8 text-mist">
            {tr(
              locale,
              'بيانات منشأتك، وطرق التواصل معك، وروابط مجلداتك، والملفات التي يرجع إليها الوكلاء.',
              'Your organisation’s details, how to reach you, links to your folders, and the files the agents refer to.',
            )}
          </p>
        </header>
        <SettingsForm />
      </NeuroSurface>
    </AdminGate>
  );
}
