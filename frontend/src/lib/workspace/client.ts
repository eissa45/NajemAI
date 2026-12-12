import { call } from '@/lib/api/call';

/** Browser calls to the signed-in workspace proxy (/api/ws/…). */
export const ws = <T,>(path: string, method: 'GET' | 'POST' | 'PUT' | 'DELETE' = 'GET', body?: unknown) =>
  call<T>(`/api/ws/${path}`, method, body);

/** Public pages: booking, shared documents and recordings (/api/open/…). */
export const pub = <T,>(path: string, method: 'GET' | 'POST' = 'GET', body?: unknown) =>
  call<T>(`/api/open/${path}`, method, body);

export const newKey = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `k${Date.now()}${Math.random().toString(16).slice(2)}`;

export type Member = { id: number; name: string };

export type JobRow = {
  id: string; kind: 'transcribe' | 'speak'; status: 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';
  progress: number; attempts: number; error: string | null; output: Record<string, unknown>; created_at: string; finished_at: string | null;
};

export const ACTIVE_JOB = (j: JobRow | null | undefined) => !!j && (j.status === 'queued' || j.status === 'running');

/** Job errors in plain words; the engine's own messages stay on the server. */
export function jobError(code: string | null, en: boolean): string {
  const t = (ar: string, e: string) => (en ? e : ar);
  switch (code) {
    case 'too_long': return t('أطول من الحد المسموح للمعالجة.', 'Longer than the processing limit.');
    case 'timeout': return t('استغرقت المعالجة أطول من الحد فأُوقفت.', 'Processing took too long and was stopped.');
    case 'engine_not_ready': return t('المحرك غير مُعدّ على الخادم بعد.', 'The engine is not set up on the server yet.');
    case 'cancelled': return t('أُلغيت.', 'Cancelled.');
    default: return t('تعذّرت المعالجة. حاول مرة أخرى.', 'Processing failed. Please try again.');
  }
}

export const fmtDuration = (s: number | null | undefined) => {
  if (s == null) return '—';
  const v = Math.round(s);
  const h = Math.floor(v / 3600);
  const m = Math.floor((v % 3600) / 60);
  const sec = v % 60;
  return `${h ? `${h}:` : ''}${String(m).padStart(h ? 2 : 1, '0')}:${String(sec).padStart(2, '0')}`;
};

export const fmtDate = (iso: string | null | undefined, en: boolean, withTime = true) =>
  iso ? new Intl.DateTimeFormat(en ? 'en-GB' : 'ar-AE', { dateStyle: 'medium', ...(withTime ? { timeStyle: 'short' } : {}), timeZone: 'Asia/Dubai' }).format(new Date(iso)) : '—';
