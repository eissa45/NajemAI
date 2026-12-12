'use client';

import { useCallback, useEffect, useState } from 'react';
import { Download, Loader2, Volume2, X } from 'lucide-react';
import { NeuroButton, NeuroCard, NeuroInput, NeuroTextarea } from '@/components/neuromorphic/NeuroPrimitives';
import { messageOf } from '@/lib/api/call';
import { ACTIVE_JOB, fmtDate, jobError, newKey, ws, type JobRow } from '@/lib/workspace/client';
import { Empty, Field, Note, PageHead, selectClass, useWsT } from './ui';

type Voice = { id: string; label_ar: string; label_en: string; max_chars?: number };
type Withheld = Voice & { reason: string };

/** Text to speech on Najem's own server engine: write or paste text, pick a voice, keep the audio. */
export function VoiceStudio() {
  const { t, en } = useWsT();
  const [jobs, setJobs] = useState<JobRow[]>([]);
  const [voices, setVoices] = useState<Voice[]>([]);
  const [withheld, setWithheld] = useState<Withheld[]>([]);
  const [engines, setEngines] = useState<Record<string, boolean>>({});
  const [maxChars, setMaxChars] = useState(30000);
  const [text, setText] = useState('');
  const [title, setTitle] = useState('');
  const [voice, setVoice] = useState('ar');
  const [rate, setRate] = useState('1');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    const data = await ws<{ jobs: JobRow[]; voices: Voice[]; withheld: Withheld[]; engines: Record<string, boolean>; max_chars: number }>('voice');
    setJobs(data.jobs); setVoices(data.voices); setWithheld(data.withheld ?? []); setEngines(data.engines); setMaxChars(data.max_chars);
    setVoice((current) => (data.voices.some((v) => v.id === current) ? current : data.voices[0]?.id ?? ''));
  }, []);
  useEffect(() => { load().catch((e) => setNote({ ok: false, text: messageOf(e) })); }, [load]);
  useEffect(() => {
    if (!jobs.some(ACTIVE_JOB)) return;
    const timer = setTimeout(() => void load(), 3000);
    return () => clearTimeout(timer);
  }, [jobs, load]);

  const ready = !!engines.speech && voices.length > 0;
  // Each voice has its own limit: the Arabic engine is slower, so it takes shorter texts.
  const limit = voices.find((v) => v.id === voice)?.max_chars ?? maxChars;
  const submit = async () => {
    setBusy(true); setNote(null);
    try {
      await ws('voice', 'POST', { text, voice, rate: Number(rate), title: title || null, idempotency_key: newKey() });
      setNote({ ok: true, text: t('بدأ توليد الصوت.', 'Speech generation started.') });
      await load();
    } catch (e) { setNote({ ok: false, text: messageOf(e) }); }
    setBusy(false);
  };

  return (
    <div className="flex flex-col gap-5">
      <PageHead title={t('استوديو الصوت', 'Voice studio')} lead={t('حوّل النص أو المستند إلى صوت عربي أو إنجليزي بمحرك يعمل على خادم نجم، بلا رسوم لكل استخدام.', 'Turn text or a document into Arabic or English speech with an engine running on Najem’s server, with no per-use fee.')} />
      {!ready && <p role="status" className="rounded-[14px] px-4 py-3 text-sm leading-7 text-amber-300 shadow-well">{t('محرك الصوت غير مُعدّ على الخادم بعد، فلا يمكن التوليد الآن.', 'The speech engine is not set up on the server yet, so generation is off for now.')}</p>}
      <Note note={note} />
      <NeuroCard className="flex flex-col gap-3">
        <div className="grid gap-3 sm:grid-cols-[1fr_12rem_8rem]">
          <Field label={t('العنوان (اختياري)', 'Title (optional)')}><NeuroInput value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
          <Field label={t('الصوت', 'Voice')}>
            <select className={selectClass} value={voice} onChange={(e) => setVoice(e.target.value)}>
              {voices.map((v) => <option key={v.id} value={v.id}>{en ? v.label_en : v.label_ar}</option>)}
            </select>
          </Field>
          <Field label={t('السرعة', 'Speed')}>
            <select className={selectClass} value={rate} onChange={(e) => setRate(e.target.value)}>
              {['0.8', '0.9', '1', '1.1', '1.25'].map((r) => <option key={r} value={r}>{r}×</option>)}
            </select>
          </Field>
        </div>
        <NeuroTextarea rows={8} value={text} maxLength={limit} onChange={(e) => setText(e.target.value)} aria-label={t('النص', 'Text')} placeholder={t('اكتب أو الصق النص هنا…', 'Write or paste the text here…')} />
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-mist">
          <span className={text.length > limit ? 'text-red-300' : undefined}>{text.length.toLocaleString()} / {limit.toLocaleString()}</span>
          <NeuroButton tone="primary" disabled={busy || !ready || !text.trim() || text.length > limit} onClick={() => void submit()}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Volume2 className="h-4 w-4" aria-hidden />}{t('ولّد الصوت', 'Generate speech')}
          </NeuroButton>
        </div>
        {withheld.filter((v) => v.reason === 'engine_not_ready').length > 0 && (
          <p className="text-xs leading-6 text-amber-300">
            {t('بانتظار إعداد محركه على الخادم:', 'Waiting for its engine on the server:')} {withheld.filter((v) => v.reason === 'engine_not_ready').map((v) => (en ? v.label_en : v.label_ar)).join('، ')}
          </p>
        )}
        {withheld.filter((v) => v.reason === 'licence_not_cleared').length > 0 && (
          <p className="text-xs leading-6 text-mist">
            {t('غير متاح:', 'Not offered:')} {withheld.filter((v) => v.reason === 'licence_not_cleared').map((v) => (en ? v.label_en : v.label_ar)).join('، ')} — {t('ترخيص بيانات تدريبه لا يسمح بالاستخدام التجاري.', 'the licence of its training data does not allow commercial use.')}
          </p>
        )}
        <p className="text-xs leading-6 text-mist">{t('استنساخ الأصوات والدبلجة غير متاحين بعد: يحتاجان خادم معالجة رسومية أو خدمة مدفوعة، وكلاهما يحتاج قرارك.', 'Voice cloning and dubbing are not available yet: they need a GPU server or a paid service, and both need your decision.')}</p>
      </NeuroCard>

      <NeuroCard>
        <h2 className="mb-3 font-semibold">{t('الملفات الصوتية', 'Audio files')}</h2>
        <ul className="flex flex-col gap-3">
          {jobs.map((j) => (
            <li key={j.id} className="flex flex-col gap-2 rounded-[14px] p-3 shadow-well">
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className="min-w-0 flex-1 truncate font-medium">{String(j.output.title ?? t('صوت', 'Audio'))}</span>
                <span className="text-xs text-mist">{fmtDate(j.created_at, en)}</span>
                {ACTIVE_JOB(j) && (
                  <>
                    <span className="flex items-center gap-1 text-xs text-mist"><Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />{j.status === 'queued' ? t('في الانتظار', 'Waiting') : t('يُولَّد', 'Generating')}</span>
                    <NeuroButton className="min-h-8 px-2" aria-label={t('إلغاء', 'Cancel')} onClick={() => void ws(`voice/${j.id}/cancel`, 'POST', {}).then(load)}><X className="h-4 w-4" aria-hidden /></NeuroButton>
                  </>
                )}
                {j.status === 'completed' && <a download className="inline-flex items-center gap-1 text-xs text-accent underline" href={`/api/ws/voice/${j.id}/file`}><Download className="h-3.5 w-3.5" aria-hidden />{t('تنزيل', 'Download')}</a>}
              </div>
              {j.status === 'completed' && <audio controls preload="none" src={`/api/ws/voice/${j.id}/file`} className="w-full" />}
              {(j.status === 'failed' || j.status === 'cancelled') && <p className="text-xs text-red-300">{jobError(j.status === 'cancelled' ? 'cancelled' : j.error, en)}</p>}
            </li>
          ))}
          {jobs.length === 0 && <li><Empty>{t('لم تولّد صوتاً بعد.', 'No audio yet.')}</Empty></li>}
        </ul>
      </NeuroCard>
    </div>
  );
}
