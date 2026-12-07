import type { Metadata } from 'next';
import { AdminGate } from '@/components/admin/AdminGate';
import { NeuroSurface } from '@/components/neuromorphic/NeuroPrimitives';
import { SettingsForm } from '@/components/settings/SettingsForm';

export const metadata: Metadata = { title: 'الإعدادات' };

export const dynamic = 'force-dynamic';

export default function SettingsPage() {
  return (
    <AdminGate>
      <NeuroSurface className="mx-auto w-[min(60rem,calc(100%-1.5rem))] pt-10">
        <header className="mb-8 max-w-2xl">
          <h1 className="text-3xl font-semibold leading-snug">الإعدادات</h1>
          <p className="mt-3 text-base leading-8 text-mist">بيانات منشأتك، وطرق التواصل معك، وروابط مجلداتك، والملفات التي يرجع إليها الوكلاء.</p>
        </header>
        <SettingsForm />
      </NeuroSurface>
    </AdminGate>
  );
}
