'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { NajemBrandMark } from '@/components/branding/NajemBrandMark';
import { NeuroButton, NeuroInput } from '@/components/neuromorphic/NeuroPrimitives';
import { cn } from '@/lib/utils';
import { useT } from '@/lib/useT';

type Mode = 'login' | 'register';

const GOOGLE_MESSAGES: Record<string, { ar: string; en: string }> = {
  failed: { ar: 'لم يكتمل الدخول عبر Google. حاول مرة أخرى.', en: 'Signing in with Google didn’t finish. Please try again.' },
  off: { ar: 'الدخول عبر Google غير مفعّل على هذا الخادم بعد.', en: 'Signing in with Google isn’t turned on for this server yet.' },
};

/**
 * The way into the app: sign in, create a new account, or continue with Google.
 * Administrators use their @najemai.ae account; the admin panel opens for them alone.
 */
export function SignInPanel(props: { google: boolean; adminOnly?: boolean }) {
  return (
    <Suspense>
      <Panel {...props} />
    </Suspense>
  );
}

function Panel({ google, adminOnly }: { google: boolean; adminOnly?: boolean }) {
  const t = useT();
  const router = useRouter();
  const params = useSearchParams();
  // Come back to the page that asked for the sign-in, without the Google status flag.
  const query = new URLSearchParams(params.toString());
  query.delete('google');
  const next = `${usePathname()}${query.size ? `?${query}` : ''}`;
  const [mode, setMode] = useState<Mode>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const googleMessage = GOOGLE_MESSAGES[params.get('google') ?? ''];
  const [error, setError] = useState(googleMessage ? t(googleMessage.ar, googleMessage.en) : '');
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/auth/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind: mode, name, email, password }),
      });
      const body = await response.json().catch(() => null);
      if (!response.ok) throw new Error(typeof body?.error === 'string' ? body.error : t('تعذر تسجيل الدخول.', 'Sign-in failed.'));
      setPassword('');
      router.refresh();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : t('تعذر تسجيل الدخول.', 'Sign-in failed.'));
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto flex min-h-[80vh] w-[min(27rem,calc(100%-1.5rem))] flex-col justify-center py-12">
      <div className="rounded-panel bg-abyss/85 p-7 shadow-raised backdrop-blur-xl">
        <div className="flex flex-col items-center gap-3 text-center">
          <NajemBrandMark variant="stacked" height={120} />
          <h1 className="mt-2 text-xl font-semibold">{adminOnly ? t('لوحة الإدارة', 'Admin panel') : mode === 'login' ? t('ادخل إلى نجم', 'Sign in to Najem') : t('أنشئ حسابك', 'Create your account')}</h1>
          <p className="text-sm leading-7 text-mist">
            {adminOnly
              ? t('للمسؤولين بحساب najemai.ae فقط.', 'For administrators with a najemai.ae account only.')
              : t('تابع بحساب Google، أو استخدم بريدك وكلمة المرور.', 'Continue with Google, or use your email and password.')}
          </p>
        </div>

        <a
          href={`/api/auth/google?next=${encodeURIComponent(next)}`}
          aria-disabled={!google}
          className={cn(
            'mt-6 flex items-center justify-center gap-3 rounded-[14px] bg-ink px-4 py-3 text-sm font-semibold text-night transition-colors hover:bg-ink/90',
            !google && 'pointer-events-none opacity-50',
          )}
        >
          <GoogleG />
          {t('المتابعة بحساب Google', 'Continue with Google')}
        </a>
        {!google && <p className="mt-2 text-center text-xs text-mist">{t('يُفعَّل بعد ضبط حساب Google على الخادم.', 'Available once Google sign-in is set up on the server.')}</p>}

        <div className="my-6 flex items-center gap-3 text-xs text-mist" aria-hidden>
          <span className="h-px flex-1 bg-tint/10" />
          {t('أو بالبريد', 'or with email')}
          <span className="h-px flex-1 bg-tint/10" />
        </div>

        <div role="tablist" aria-label={t('طريقة الدخول', 'Sign-in method')} className="relative grid grid-cols-2 gap-1 rounded-[14px] p-1 shadow-well">
          {(['login', 'register'] as Mode[]).map(key => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={mode === key}
              onClick={() => {
                setMode(key);
                setError('');
              }}
              className={cn(
                'rounded-[10px] py-2 text-sm font-medium transition-colors',
                mode === key ? 'bg-brand-royal/70 text-ink shadow-violet' : 'text-mist hover:text-ink',
              )}
            >
              {key === 'login' ? t('تسجيل الدخول', 'Sign in') : t('حساب جديد', 'New account')}
            </button>
          ))}
        </div>

        <form onSubmit={submit} className="mt-5 flex flex-col gap-3">
          {mode === 'register' && (
            <>
              <label htmlFor="auth-name" className="text-sm font-medium">{t('الاسم', 'Name')}</label>
              <NeuroInput id="auth-name" autoComplete="name" value={name} onChange={event => setName(event.target.value)} required />
            </>
          )}
          <label htmlFor="auth-email" className="text-sm font-medium">{t('البريد الإلكتروني', 'Email')}</label>
          <NeuroInput id="auth-email" type="email" autoComplete="email" dir="ltr" value={email} onChange={event => setEmail(event.target.value)} required />
          <label htmlFor="auth-password" className="text-sm font-medium">{t('كلمة المرور', 'Password')}</label>
          <NeuroInput
            id="auth-password"
            type="password"
            autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
            minLength={mode === 'register' ? 10 : undefined}
            dir="ltr"
            value={password}
            onChange={event => setPassword(event.target.value)}
            aria-describedby={mode === 'register' ? 'auth-hint' : undefined}
            required
          />
          {mode === 'register' && <p id="auth-hint" className="text-xs text-mist">{t('10 أحرف على الأقل.', 'At least 10 characters.')}</p>}
          {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
          <NeuroButton type="submit" tone="primary" disabled={busy} className="mt-1">
            {busy && <Loader2 className="h-4 w-4 animate-spin" />}
            {mode === 'login' ? t('تسجيل الدخول', 'Sign in') : t('إنشاء الحساب', 'Create account')}
          </NeuroButton>
        </form>
      </div>
    </div>
  );
}

function GoogleG() {
  return (
    <svg viewBox="0 0 48 48" className="h-5 w-5" aria-hidden>
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3 0 5.8 1.1 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3 0 5.8 1.1 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  );
}
