import type { Metadata } from 'next';
import { ClosingsSection } from '@/components/account/ClosingsSection';
import { NeuroCard, NeuroSurface } from '@/components/neuromorphic/NeuroPrimitives';
import { currentUser } from '@/lib/admin/session';
import { tr } from '@/lib/i18n';

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  return { title: tr(locale, 'إقفال اليوم', 'Daily closing') };
}

export const dynamic = 'force-dynamic';

/** A day's sales entered by hand, on its own page from the Work menu. */
export default async function DailyClosingPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const user = await currentUser();
  if (!user) return null; // the app layout has already asked for a sign-in

  return (
    <NeuroSurface className="mx-auto flex w-[min(52rem,calc(100%-1.5rem))] flex-col gap-6 pt-10">
      {user.role === 'admin' ? (
        <NeuroCard>
          <p className="text-sm leading-7 text-mist">
            {tr(locale, 'إقفال اليوم لأصحاب المنشآت، وليس لحساب المسؤول.', 'Daily closing is for business owners, not the administrator account.')}
          </p>
        </NeuroCard>
      ) : (
        <ClosingsSection />
      )}
    </NeuroSurface>
  );
}
