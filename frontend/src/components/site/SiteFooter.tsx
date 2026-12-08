import Link from 'next/link';
import { NajemBrandMark } from '@/components/branding/NajemBrandMark';
import { COMPANIES } from '@/lib/agents/catalog';
import { COMPANY_SHORT } from '@/lib/agents/companyStyle';

/** Footer panel resting on the aurora horizon. */
export function SiteFooter({ locale }: { locale: string }) {
  return (
    <footer className="relative mt-24 overflow-hidden px-3 pb-3 pt-20">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 bottom-0 h-[30rem]"
        style={{
          background:
            'radial-gradient(46rem 16rem at 50% 78%, rgb(200 165 106 / 0.4), transparent 70%), radial-gradient(30rem 14rem at 82% 85%, rgb(106 46 187 / 0.55), transparent 70%), radial-gradient(30rem 14rem at 18% 85%, rgb(59 13 106 / 0.6), transparent 70%)',
        }}
      />
      <div className="relative mx-auto grid grid-cols-[minmax(0,1fr)] w-[min(72rem,100%)] gap-10 rounded-panel bg-night/90 p-8 shadow-raised backdrop-blur-xl sm:grid-cols-2 lg:grid-cols-[1.4fr_1fr_1fr_1fr]">
        <div className="flex flex-col items-start gap-4">
          <NajemBrandMark height={40} />
          <p className="max-w-xs text-sm leading-7 text-mist">منصة إماراتية لتنسيق الوكلاء الذكيين في المالية والقانون والعمليات.</p>
        </div>
        <FooterColumn title="المنصة">
          <FooterLink href={`/${locale}/workflow`}>منشئ سير العمل</FooterLink>
          <FooterLink href={`/${locale}/invoices/audit`}>تدقيق فواتير المشتريات</FooterLink>
          <FooterLink href={`/${locale}#how`}>كيف يعمل نجم</FooterLink>
          <FooterLink href={`/${locale}/chat`}>المحادثة</FooterLink>
        </FooterColumn>
        <FooterColumn title="الشركات">
          {COMPANIES.map(company => (
            <li key={company.id} className="flex items-baseline justify-between gap-3 text-sm text-ink/85">
              <span className="min-w-0 flex-1 truncate">{COMPANY_SHORT[company.id] ?? company.name_ar}</span>
              <span className="shrink-0 tabular-nums text-mist">{company.agent_count}</span>
            </li>
          ))}
        </FooterColumn>
        <FooterColumn title="الحماية">
          <li className="text-sm text-ink/85">إخفاء البيانات الشخصية قبل المعالجة</li>
          <li className="text-sm text-ink/85">نموذج قضائي محلي للعقود والقضايا</li>
          <li className="text-sm text-ink/85">اعتماد بشري لما يتجاوز الحد</li>
        </FooterColumn>
        <p className="border-t border-white/10 pt-6 text-xs text-mist sm:col-span-2 lg:col-span-4">
          © {new Date().getFullYear()} نجم للذكاء الاصطناعي
          <Link href={`/${locale}/plans`} className="ms-4 underline underline-offset-4 transition-colors hover:text-accent">
            الباقات
          </Link>
          <Link href={`/${locale}/privacy`} className="ms-4 underline underline-offset-4 transition-colors hover:text-accent">
            سياسة الخصوصية
          </Link>
        </p>
      </div>
    </footer>
  );
}

function FooterColumn({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <h2 className="mb-4 text-sm font-semibold text-mist">{title}</h2>
      <ul className="flex flex-col gap-3">{children}</ul>
    </div>
  );
}

function FooterLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <li>
      <Link href={href} className="text-sm text-ink/85 transition-colors hover:text-accent">
        {children}
      </Link>
    </li>
  );
}
