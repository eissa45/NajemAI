import Link from 'next/link';
import { NajemBrandMark } from '@/components/branding/NajemBrandMark';

export default function NotFound() {
  return (
    <html lang="ar" dir="rtl">
      <body style={{ fontFamily: 'system-ui', background: '#0D0B0E', color: '#F7F3EA', display: 'grid', placeItems: 'center', minHeight: '100vh', margin: 0 }}>
        <div style={{ textAlign: 'center', lineHeight: 2, display: 'grid', justifyItems: 'center', gap: 16 }}>
          <span style={{ ['--najem-logo-ink' as string]: '#F7F3EA', ['--najem-logo-mark' as string]: '#C8A56A' }}><NajemBrandMark height={56} /></span>
          <p>لا توجد صفحة بهذا العنوان.</p>
          <Link href="/ar" style={{ color: '#C8A56A' }}>العودة إلى الصفحة الرئيسية</Link>
        </div>
      </body>
    </html>
  );
}
