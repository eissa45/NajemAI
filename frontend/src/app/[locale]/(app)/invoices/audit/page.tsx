import type { Metadata } from 'next';
import { InvoiceAuditSplitView } from '@/components/invoices/InvoiceAuditSplitView';
import { NeuroSurface } from '@/components/neuromorphic/NeuroPrimitives';
import { tr } from '@/lib/i18n';

type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale } = await params;
  return { title: tr(locale, 'تدقيق فواتير المشتريات', 'Purchase invoice audit') };
}

export default async function InvoiceAuditPage({ params }: Props) {
  const { locale } = await params;
  return (
    <NeuroSurface className="mx-auto w-[min(80rem,calc(100%-1.5rem))] pt-10">
      <header className="mb-8 max-w-3xl">
        <h1 className="text-balance text-3xl font-semibold leading-snug sm:text-4xl">{tr(locale, 'تدقيق فواتير المشتريات', 'Purchase invoice audit')}</h1>
        <p className="mt-3 text-base leading-8 text-mist">
          {tr(
            locale,
            'عدّل البنود ليُعاد احتساب الضريبة والإجمالي فوراً؛ ما يتجاوز 50,000 درهم يُصعَّد للإدارة عبر واتساب.',
            'Edit the lines and VAT and the total are recalculated at once. Anything over AED 50,000 goes to management on WhatsApp.',
          )}
        </p>
      </header>
      <InvoiceAuditSplitView />
    </NeuroSurface>
  );
}
