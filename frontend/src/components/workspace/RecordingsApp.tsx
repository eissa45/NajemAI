'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Circle, FileText, Link2, Loader2, Mic, MonitorUp, Square, Trash2, Wand2 } from 'lucide-react';
import { NeuroButton, NeuroCard, NeuroInput, NeuroPill } from '@/components/neuromorphic/NeuroPrimitives';
import { messageOf } from '@/lib/api/call';
import { ACTIVE_JOB, fmtDate, fmtDuration, jobError, ws, type JobRow } from '@/lib/workspace/client';
import { cn } from '@/lib/utils';
import { Empty, Note, PageHead, useWsT } from './ui';

type Recording = { id: string; title: string; kind: string; status: string; size: number; duration_seconds: number | null; created_at: string; transcribed?: boolean; author?: string | null };
type Detail = Recording & {
  transcript: { text: string; segments: { start: number; end: number; text: string }[]; duration: number; model: string; seconds: number } | null;
  job: JobRow | null; engines: Record<string, boolean>;
};

const pickMime = (video: boolean) => {
  const options = video ? ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'] : ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'];
  return options.find((m) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(m)) ?? '';
};

/**
 * Screen or voice recording: the browser records and sends the file in pieces while recording,
 * so a long meeting is never one big upload. Transcription runs on Najem's own server engine.
 */
export function RecordingsApp() {
  const { t, en } = useWsT();
  const [list, setList] = useState<Recording[]>([]);
  const [engines, setEngines] = useState<Record<string, boolean>>({});
  const [open, setOpen] = useState<Detail | null>(null);
  const [title, setTitle] = useState('');
  const [autoTranscribe, setAutoTranscribe] = useState(true);
  const [recording, setRecording] = useState<null | { kind: 'screen' | 'audio'; started: number }>(null);
  const [uploaded, setUploaded] = useState(0);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [, tick] = useState(0);
  const media = useRef<{ recorder: MediaRecorder; streams: MediaStream[]; id: string; queue: Promise<void>; index: number; failed: boolean; started: number } | null>(null);
  const player = useRef<HTMLMediaElement | null>(null);

  const load = useCallback(async () => {
    const data = await ws<{ recordings: Recording[]; engines: Record<string, boolean> }>('recordings');
    setList(data.recordings); setEngines(data.engines);
  }, []);
  const show = useCallback(async (id: string) => {
    try { setOpen(await ws<Detail>(`recordings/${id}`)); } catch (e) { setNote({ ok: false, text: messageOf(e) }); }
  }, []);
  useEffect(() => { load().catch((e) => setNote({ ok: false, text: messageOf(e) })); }, [load]);

  // A running transcription is followed until it ends.
  useEffect(() => {
    if (!open || !ACTIVE_JOB(open.job)) return;
    const timer = setTimeout(() => void show(open.id), 4000);
    return () => clearTimeout(timer);
  }, [open, show]);
  useEffect(() => {
    if (!recording) return;
    const timer = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(timer);
  }, [recording]);

  const start = async (kind: 'screen' | 'audio') => {
    setNote(null);
    try {
      const streams: MediaStream[] = [];
      let stream: MediaStream;
      if (kind === 'screen') {
        const screen = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
        streams.push(screen);
        const mic = await navigator.mediaDevices.getUserMedia({ audio: true }).catch(() => null);
        if (mic) streams.push(mic);
        stream = new MediaStream([...screen.getVideoTracks(), ...(mic?.getAudioTracks() ?? screen.getAudioTracks())]);
      } else {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        streams.push(stream);
      }
      const mime = pickMime(kind === 'screen');
      const made = await ws<Recording>('recordings', 'POST', {
        title: title.trim() || (kind === 'screen' ? t('تسجيل شاشة', 'Screen recording') : t('تسجيل صوتي', 'Voice recording')) + ` ${new Date().toLocaleString(en ? 'en-GB' : 'ar-AE')}`,
        kind, mime: mime || (kind === 'screen' ? 'video/webm' : 'audio/webm'), transcribe: autoTranscribe,
      });
      const recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      const state = { recorder, streams, id: made.id, queue: Promise.resolve(), index: 0, failed: false, started: Date.now() };
      media.current = state;
      setUploaded(0);
      recorder.ondataavailable = (event) => {
        if (!event.data.size) return;
        const index = state.index++;
        // Pieces go up one after another, in order; the server refuses a gap.
        state.queue = state.queue.then(async () => {
          if (state.failed) return;
          const response = await fetch(`/api/ws/recordings/${state.id}/chunks/${index}`, { method: 'PUT', headers: { 'Content-Type': 'application/octet-stream' }, body: event.data });
          if (!response.ok) { state.failed = true; throw new Error((await response.json().catch(() => null))?.error ?? 'upload'); }
          setUploaded((n) => n + event.data.size);
        }).catch((e) => { state.failed = true; setNote({ ok: false, text: messageOf(e) }); });
      };
      // If the person ends screen sharing from the browser's own bar, the recording ends too.
      streams[0].getVideoTracks()[0]?.addEventListener('ended', () => { if (recorder.state === 'recording') recorder.stop(); });
      recorder.onstop = () => void finish();
      recorder.start(4000);
      setRecording({ kind, started: Date.now() });
    } catch (e) {
      setNote({ ok: false, text: e instanceof DOMException ? t('لم يُسمح بالتسجيل من المتصفح.', 'The browser did not allow recording.') : messageOf(e) });
    }
  };

  const finish = async () => {
    const state = media.current;
    if (!state) return;
    state.streams.forEach((s) => s.getTracks().forEach((tr) => tr.stop()));
    const seconds = Math.round((Date.now() - state.started) / 1000);
    setRecording(null); setBusy(true);
    await state.queue;
    media.current = null;
    if (state.failed) { setBusy(false); return; }
    try {
      await ws(`recordings/${state.id}/complete`, 'POST', { duration_seconds: seconds });
      setNote({ ok: true, text: autoTranscribe && engines.transcription ? t('حُفظ التسجيل وبدأ التفريغ.', 'Saved. Transcription has started.') : t('حُفظ التسجيل.', 'Recording saved.') });
      await load(); await show(state.id);
    } catch (e) { setNote({ ok: false, text: messageOf(e) }); }
    setBusy(false);
  };

  const run = async (work: () => Promise<unknown>, done: string) => {
    setBusy(true); setNote(null);
    try { await work(); setNote({ ok: true, text: done }); } catch (e) { setNote({ ok: false, text: messageOf(e) }); }
    setBusy(false);
  };

  const elapsed = recording ? Math.round((Date.now() - recording.started) / 1000) : 0;
  const fileUrl = (r: Recording) => `/api/ws/recordings/${r.id}/file`;

  return (
    <div className="flex flex-col gap-5">
      <PageHead title={t('التسجيل والتفريغ', 'Recording and transcription')} lead={t('سجّل شاشتك أو صوتك من المتصفح. يُفرَّغ الكلام على خادم نجم نفسه، ويحوّله وكيل الاجتماعات إلى محضر ومهام.', 'Record your screen or voice in the browser. Speech is transcribed on Najem’s own server, and the meetings agent turns it into minutes and tasks.')} />
      {!engines.transcription && (
        <p role="status" className="rounded-[14px] px-4 py-3 text-sm leading-7 text-amber-300 shadow-well">
          {t('التسجيل يعمل. التفريغ النصي متوقف حتى يُثبَّت محرك التفريغ على الخادم ويجتاز فحصه.', 'Recording works. Transcription stays off until the transcription engine is installed on the server and passes its check.')}
        </p>
      )}
      <Note note={note} />
      <NeuroCard className="flex flex-wrap items-end gap-3">
        <label className="flex min-w-[14rem] flex-1 flex-col gap-1 text-sm">
          <span className="text-mist">{t('عنوان التسجيل', 'Recording title')}</span>
          <NeuroInput value={title} onChange={(e) => setTitle(e.target.value)} disabled={!!recording} placeholder={t('اجتماع فريق المبيعات', 'Sales team meeting')} />
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={autoTranscribe} disabled={!!recording || !engines.transcription} onChange={(e) => setAutoTranscribe(e.target.checked)} />
          {t('فرّغه نصياً بعد الانتهاء', 'Transcribe when done')}
        </label>
        {recording ? (
          <NeuroButton tone="primary" onClick={() => media.current?.recorder.stop()}>
            <Square className="h-4 w-4" aria-hidden />{t('إنهاء التسجيل', 'Stop recording')} {fmtDuration(elapsed)}
          </NeuroButton>
        ) : (
          <>
            <NeuroButton tone="primary" disabled={busy} onClick={() => void start('screen')}><MonitorUp className="h-4 w-4" aria-hidden />{t('سجّل الشاشة', 'Record screen')}</NeuroButton>
            <NeuroButton disabled={busy} onClick={() => void start('audio')}><Mic className="h-4 w-4" aria-hidden />{t('سجّل الصوت', 'Record voice')}</NeuroButton>
          </>
        )}
        {recording && (
          <p className="flex w-full items-center gap-2 text-sm text-mist" role="status">
            <Circle className="h-3 w-3 animate-pulse fill-red-400 text-red-400" aria-hidden />
            {t('يُسجَّل الآن ويُرفع أولاً بأول', 'Recording and uploading as it goes')} · {(uploaded / 1048576).toFixed(1)} MB
          </p>
        )}
      </NeuroCard>

      <div className="grid gap-5 lg:grid-cols-[18rem_1fr]">
        <NeuroCard className="self-start">
          <ul className="relative flex max-h-[60vh] flex-col gap-1 overflow-y-auto">
            {list.map((r) => (
              <li key={r.id}>
                <button type="button" onClick={() => void show(r.id)} className={cn('w-full rounded-[12px] px-3 py-2 text-start text-sm', open?.id === r.id ? 'bg-accent/10 text-accent' : 'hover:bg-tint/5')}>
                  <span className="block truncate font-medium">{r.title}</span>
                  <span className="block text-xs text-mist">{fmtDuration(r.duration_seconds)} · {fmtDate(r.created_at, en)}{r.transcribed ? ` · ${t('مفرّغ', 'transcribed')}` : ''}</span>
                </button>
              </li>
            ))}
            {list.length === 0 && <li><Empty>{t('لا توجد تسجيلات بعد.', 'No recordings yet.')}</Empty></li>}
          </ul>
        </NeuroCard>

        <NeuroCard className="flex min-w-0 flex-col gap-4">
          {open ? (
            <>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <h2 className="text-lg font-semibold">{open.title}</h2>
                  <p className="text-xs text-mist">{fmtDuration(open.duration_seconds)} · {(open.size / 1048576).toFixed(1)} MB</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {!open.transcript && open.engines.transcription && !ACTIVE_JOB(open.job) && (
                    <NeuroButton disabled={busy} onClick={() => void run(async () => { await ws(`recordings/${open.id}/transcribe`, 'POST', {}); await show(open.id); }, t('بدأ التفريغ.', 'Transcription started.'))}><Wand2 className="h-4 w-4" aria-hidden />{t('فرّغ نصياً', 'Transcribe')}</NeuroButton>
                  )}
                  {open.transcript && (
                    <NeuroButton disabled={busy} onClick={() => void run(async () => { const d = await ws<{ doc_id: string }>(`recordings/${open.id}/doc`, 'POST', {}); location.href = `/${en ? 'en' : 'ar'}/docs?doc=${d.doc_id}`; }, t('أُنشئ مستند النص.', 'Transcript document created.'))}>
                      <FileText className="h-4 w-4" aria-hidden />{t('حفظه مستنداً', 'Save as document')}
                    </NeuroButton>
                  )}
                  <NeuroButton disabled={busy} onClick={() => void run(async () => {
                    const link = await ws<{ token: string }>(`recordings/${open.id}/links`, 'POST', { days: 7 });
                    await navigator.clipboard?.writeText(`${location.origin}/${en ? 'en' : 'ar'}/shared/recording/${link.token}`).catch(() => undefined);
                  }, t('نُسخ رابط مشاركة صالح 7 أيام.', 'A 7-day share link was copied.'))}><Link2 className="h-4 w-4" aria-hidden />{t('رابط مشاركة', 'Share link')}</NeuroButton>
                  <NeuroButton aria-label={t('حذف', 'Delete')} disabled={busy} onClick={() => { if (confirm(t('حذف التسجيل ونصه نهائياً؟', 'Delete the recording and its transcript for good?'))) void run(async () => { await ws(`recordings/${open.id}`, 'DELETE'); setOpen(null); await load(); }, t('حُذف التسجيل.', 'Recording deleted.')); }}>
                    <Trash2 className="h-4 w-4" aria-hidden />
                  </NeuroButton>
                </div>
              </div>
              {open.kind === 'screen'
                ? <video ref={(el) => { player.current = el; }} controls preload="metadata" src={fileUrl(open)} className="w-full rounded-[14px] bg-black" />
                : <audio ref={(el) => { player.current = el; }} controls preload="metadata" src={fileUrl(open)} className="w-full" />}
              {open.job && ACTIVE_JOB(open.job) && (
                <p role="status" className="flex items-center gap-2 text-sm text-mist"><Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                  {open.job.status === 'queued' ? t('في انتظار محرك التفريغ', 'Waiting for the transcription engine') : `${t('يُفرَّغ الآن', 'Transcribing')} ${Math.round(open.job.progress * 100)}%`}
                </p>
              )}
              {open.job?.status === 'failed' && <p role="alert" className="text-sm text-red-300">{jobError(open.job.error, en)}</p>}
              {open.transcript && (
                <section className="flex flex-col gap-2">
                  <h3 className="flex items-center gap-2 font-semibold">{t('النص', 'Transcript')} <NeuroPill>{t('محلي على خادم نجم', 'Local on Najem’s server')}</NeuroPill></h3>
                  <ol className="relative flex max-h-[50vh] flex-col gap-1 overflow-y-auto text-sm leading-7">
                    {open.transcript.segments.map((s, i) => (
                      <li key={i} className="flex gap-3">
                        <button type="button" className="shrink-0 font-mono text-xs text-accent" dir="ltr" onClick={() => { if (player.current) { player.current.currentTime = s.start; void player.current.play(); } }}>{fmtDuration(s.start)}</button>
                        <span>{s.text}</span>
                      </li>
                    ))}
                  </ol>
                </section>
              )}
            </>
          ) : <Empty>{t('اختر تسجيلاً لتشغيله وقراءة نصه.', 'Pick a recording to play it and read its transcript.')}</Empty>}
        </NeuroCard>
      </div>
    </div>
  );
}
