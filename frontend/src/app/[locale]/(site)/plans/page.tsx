import { redirect } from 'next/navigation';

/**
 * The old plans page is retired: the owner adopted the new homepage (najemai.ae), whose plans
 * section replaces it. Old links land there.
 */
export default async function PlansPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  redirect(`/${locale === 'en' ? 'en' : 'ar'}#plans`);
}
