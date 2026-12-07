import Link from 'next/link';

export default function NotFound() {
  return (
    <html lang="ar" dir="rtl">
      <body style={{ fontFamily: 'system-ui', background: '#12071F', color: '#F7F3EA', display: 'grid', placeItems: 'center', minHeight: '100vh', margin: 0 }}>
        <div style={{ textAlign: 'center', lineHeight: 2 }}>
          <p>لا توجد صفحة بهذا العنوان.</p>
          <Link href="/ar" style={{ color: '#C8A56A' }}>العودة إلى الصفحة الرئيسية</Link>
        </div>
      </body>
    </html>
  );
}
