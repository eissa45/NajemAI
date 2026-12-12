import type { ReactNode } from 'react';
import { ShieldOff } from 'lucide-react';
import { SignInPanel } from '@/components/auth/SignInPanel';
import { NeuroCard, NeuroSurface } from '@/components/neuromorphic/NeuroPrimitives';
import { AppSidebar } from '@/components/site/AppSidebar';
import { authConfigured, currentUser, googleConfigured } from '@/lib/admin/session';
import { payrollAllowed } from '@/lib/payroll/access';
import { tr } from '@/lib/i18n';

// Every app page reads the session cookie.
export const dynamic = 'force-dynamic';

/**
 * Inside the app: signed-in accounts only, and the side menu lives here, never on the site.
 * Without a session the page shows the three ways in: sign in, a new account, or Google.
 */
export default async function AppLayout({ children, params }: { children: ReactNode; params: Promise<{ locale: string }> }) {
  const { locale } = await params;

  if (!authConfigured()) {
    return (
      <main id="content">
        <NeuroSurface className="mx-auto w-[min(32rem,calc(100%-1.5rem))] pt-24">
          <NeuroCard className="flex flex-col items-center gap-3 py-10 text-center">
            <ShieldOff className="h-8 w-8 text-mist" aria-hidden />
            <h1 className="text-xl font-semibold">{tr(locale, 'تسجيل الدخول غير مفعّل', 'Sign-in is not turned on')}</h1>
            <p className="max-w-sm text-sm leading-7 text-mist">{tr(locale, 'يُفعَّل بعد ضبط مفتاح الجلسات على الخادم.', 'It turns on once the session key is set on the server.')}</p>
          </NeuroCard>
        </NeuroSurface>
      </main>
    );
  }

  const user = await currentUser();
  if (!user) {
    return (
      <main id="content">
        <SignInPanel google={googleConfigured()} />
      </main>
    );
  }

  return (
    <>
      {/* Payroll is the plan holder's, and a member's only when given the payroll task. */}
      <AppSidebar locale={locale} user={user} payroll={await payrollAllowed(user)} />
      {/* The page scrolls as a whole; on large screens it sits beside the fixed side rail. */}
      <div className="lg:ps-[16.5rem]">
        <main id="content" className="pb-16">{children}</main>
      </div>
    </>
  );
}
