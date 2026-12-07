import Link from 'next/link';

export default function NotFound() {
  return (
    <html lang="ar" dir="rtl">
      <body style={{ fontFamily: 'system-ui', background: '#060D1E', color: '#E6EDF8', display: 'grid', placeItems: 'center', minHeight: '100vh', margin: 0 }}>
        <div style={{ textAlign: 'center', lineHeight: 2 }}>
          <p>لا توجد صفحة بهذا العنوان.</p>
          <Link href="/ar" style={{ color: '#15BEDD' }}>العودة إلى الصفحة الرئيسية</Link>
        </div>
      </body>
    </html>
  );
}
