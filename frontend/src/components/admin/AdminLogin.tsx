'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Loader2, LockKeyhole } from 'lucide-react';
import { NeuroButton, NeuroCard, NeuroInput, NeuroSurface } from '@/components/neuromorphic/NeuroPrimitives';

export function AdminLogin() {
  const router = useRouter();
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!password) return;
    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/admin/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      });
      const body = await response.json().catch(() => null);
      if (!response.ok) throw new Error(typeof body?.error === 'string' ? body.error : 'تعذر تسجيل الدخول.');
      setPassword('');
      router.refresh();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'تعذر تسجيل الدخول.');
      setBusy(false);
    }
  }

  return (
    <NeuroSurface className="mx-auto w-[min(26rem,calc(100%-1.5rem))] pt-16">
      <NeuroCard className="flex flex-col gap-5">
        <div className="flex items-center gap-3">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-najem-cyan shadow-well">
            <LockKeyhole className="h-5 w-5" aria-hidden />
          </span>
          <div className="min-w-0">
            <h1 className="text-lg font-semibold">لوحة الإدارة</h1>
            <p className="text-sm text-mist">للمسؤول فقط.</p>
          </div>
        </div>
        <form onSubmit={submit} className="flex flex-col gap-3">
          <label htmlFor="admin-password" className="text-sm font-medium">كلمة المرور</label>
          <NeuroInput
            id="admin-password"
            type="password"
            autoComplete="current-password"
            autoFocus
            dir="ltr"
            value={password}
            onChange={event => setPassword(event.target.value)}
            aria-invalid={Boolean(error)}
            aria-describedby={error ? 'admin-error' : undefined}
          />
          {error && <p id="admin-error" role="alert" className="text-sm text-red-300">{error}</p>}
          <NeuroButton type="submit" tone="primary" disabled={busy || !password} className="mt-1">
            {busy && <Loader2 className="h-4 w-4 animate-spin" />}
            تسجيل الدخول
          </NeuroButton>
        </form>
      </NeuroCard>
    </NeuroSurface>
  );
}
