import type { Metadata } from 'next';
import { Suspense } from 'react';
import { AdminGate } from '@/components/admin/AdminGate';
import { NajemChat } from '@/components/chat/NajemChat';

export const metadata: Metadata = { title: 'نجم بوت' };

// Reads the session cookie: the bot spends model credits, so it sits behind the admin sign-in for now.
export const dynamic = 'force-dynamic';

export default async function ChatPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  return (
    <AdminGate>
      <Suspense>
        <NajemChat locale={locale} />
      </Suspense>
    </AdminGate>
  );
}
