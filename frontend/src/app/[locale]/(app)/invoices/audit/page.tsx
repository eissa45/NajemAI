import type { Metadata } from 'next';
import { InvoiceAuditSplitView } from '@/components/invoices/InvoiceAuditSplitView';
import { NeuroSurface } from '@/components/neuromorphic/NeuroPrimitives';

export const metadata: Metadata = { title: 'تدقيق فواتير المشتريات' };

export default function InvoiceAuditPage() {
  return (
    <NeuroSurface className="mx-auto w-[min(80rem,calc(100%-1.5rem))] pt-10">
      <header className="mb-8 max-w-3xl">
        <h1 className="text-balance text-3xl font-semibold leading-snug sm:text-4xl">تدقيق فواتير المشتريات</h1>
        <p className="mt-3 text-base leading-8 text-mist">عدّل البنود ليُعاد احتساب الضريبة والإجمالي فوراً؛ ما يتجاوز 50,000 درهم يُصعَّد للإدارة عبر واتساب.</p>
      </header>
      <InvoiceAuditSplitView />
    </NeuroSurface>
  );
}
