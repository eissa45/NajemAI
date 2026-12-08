import { NextResponse, type NextRequest } from 'next/server';
import { DEFAULT_LOCALE } from '@/lib/i18n';

/**
 * Sends "/" (and any path without a locale) to the Arabic app. Only the home page has an
 * English version, so /en/… is sent to the same page in Arabic.
 */
export function middleware(req: NextRequest) {
  const url = req.nextUrl.clone();
  const path = url.pathname.startsWith('/en/') ? url.pathname.slice(3) : url.pathname;
  url.pathname = `/${DEFAULT_LOCALE}${path === '/' ? '' : path}`;
  return NextResponse.redirect(url);
}

export const config = {
  // ocr/ holds the in-browser OCR engine (scripts/copy-ocr-assets.cjs).
  matcher: ['/((?!api|_next|assets|ocr/|favicon.ico|robots.txt|ar(?:/|$)|en/?$).*)'],
};
