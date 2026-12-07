import type { Metadata } from 'next';
import { Suspense } from 'react';
import { NajemChat } from '@/components/chat/NajemChat';

export const metadata: Metadata = { title: 'نجم بوت' };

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
