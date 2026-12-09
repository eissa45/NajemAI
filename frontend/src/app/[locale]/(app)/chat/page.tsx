import type { Metadata } from 'next';
import { Suspense } from 'react';
import { NajemChat } from '@/components/chat/NajemChat';
import { tr } from '@/lib/i18n';

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  return { title: tr(locale, 'نجم بوت', 'Najem Bot') };
}

// Reads the session cookie: the app layout lets signed-in accounts only.
export const dynamic = 'force-dynamic';

export default async function ChatPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  return (
    <Suspense>
      <NajemChat locale={locale} />
    </Suspense>
  );
}
