import { NextResponse, type NextRequest } from 'next/server';
import { DEFAULT_LOCALE } from '@/lib/i18n';

/** Sends "/" (and any path without a locale) to the Arabic app. */
export function middleware(req: NextRequest) {
  const url = req.nextUrl.clone();
  url.pathname = `/${DEFAULT_LOCALE}${url.pathname === '/' ? '' : url.pathname}`;
  return NextResponse.redirect(url);
}

export const config = {
  // ocr/ holds the in-browser OCR engine (scripts/copy-ocr-assets.cjs).
  matcher: ['/((?!api|_next|assets|ocr/|favicon.ico|robots.txt|ar(?:/|$)).*)'],
};
