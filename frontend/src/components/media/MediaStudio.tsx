'use client';

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Clapperboard, Download, ImageIcon, Loader2, RotateCcw, Upload, X } from 'lucide-react';
import { NeuroButton, NeuroCard, NeuroPill, NeuroTextarea } from '@/components/neuromorphic/NeuroPrimitives';
import { call, messageOf } from '@/lib/api/call';
import { useLocale } from '@/lib/useT';
import { cn } from '@/lib/utils';
import { ACTIVE, MEDIA_INPUT_MAX_BYTES, MEDIA_INPUT_TYPES, type MediaCapabilities, type MediaJob, type MediaKind } from '@/types/media';

type T = (ar: string, en: string) => string;

const ASPECT: Record<string, [string, string]> = {
  square: ['مربّع', 'Square'],
  landscape: ['أفقي', 'Landscape'],
  portrait: ['عمودي', 'Portrait'],
};
const QUALITY: Record<string, [string, string]> = { standard: ['عادية', 'Standard'], high: ['عالية', 'High'] };

/** The job's real state on our side and on the GPU server; no invented progress. */
function statusText(job: MediaJob, t: T): string {
  switch (job.status) {
    case 'queued': return t('في الانتظار لدى نجم', 'Waiting in Najem');
    case 'submitted': return t('في طابور خادم التوليد', 'In the generation server’s queue');
    case 'running': return t('يُولَّد الآن على خادم التوليد', 'Generating on the server now');
    case 'completed': return t('جاهز', 'Ready');
    default: return t('تعذّر التوليد', 'Generation failed');
  }
}

function errorText(code: string | null, t: T): string {
  switch (code) {
    case 'gpu_memory': return t('لم تكفِ ذاكرة خادم التوليد لهذا الطلب. جرّب جودة عادية أو مدة أقصر.', 'The server ran out of GPU memory. Try standard quality or a shorter clip.');
    case 'timeout': return t('استغرق الطلب أطول من الحد المسموح فأُوقف.', 'It took longer than allowed and was stopped.');
    case 'model_missing':
    case 'model_not_ready': return t('النموذج غير جاهز على خادم التوليد.', 'The model is not ready on the generation server.');
    case 'bad_output': return t('الملف الناتج لم يكن سليماً فلم يُحفظ.', 'The resulting file was damaged, so it was not kept.');
    case 'image_type':
    case 'image_too_large': return t('الصورة المرفوعة غير مقبولة.', 'The uploaded image was not accepted.');
    default: return t('تعذّر التوليد. حاول مرة أخرى.', 'Generation failed. Please try again.');
  }
}

const minutes = (from: string | null, to: string | null, en: boolean) => {
  if (!from) return null;
  const seconds = Math.max(0, Math.round(((to ? Date.parse(to) : Date.now()) - Date.parse(from)) / 1000));
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return en ? `${m}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
};

/** Arabic counting: 3 to 10 take the plural (ثوانٍ), 11 and above the singular (ثانية). */
const secondsAr = (n: number) => `${n} ${n >= 3 && n <= 10 ? 'ثوانٍ' : 'ثانية'}`;

const newKey = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `k${Date.now()}${Math.random().toString(16).slice(2)}`);

/**
 * Image or Video: describe it, choose what the installed model supports, generate, and keep the
 * result in the account's history. Generation runs on Najem's own GPU server.
 */
export function MediaStudio({ kind, fromJob }: { kind: MediaKind; fromJob?: string | null }) {
  const locale = useLocale();
  const en = locale === 'en';
  const t: T = (ar, english) => (en ? english : ar);
  const [caps, setCaps] = useState<MediaCapabilities | null>(null);
  const [jobs, setJobs] = useState<MediaJob[]>([]);
  const [prompt, setPrompt] = useState('');
  const [aspect, setAspect] = useState(kind === 'image' ? 'square' : 'landscape');
  const [quality, setQuality] = useState('standard');
  const [duration, setDuration] = useState(4);
  const [mode, setMode] = useState<'text' | 'image'>(fromJob ? 'image' : 'text');
  const [upload, setUpload] = useState<File | null>(null);
  const [source, setSource] = useState<string | null>(fromJob ?? null);
  const [sending, setSending] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [, tick] = useState(0);
  const pending = useRef<string | null>(null);
  const picker = useRef<HTMLInputElement>(null);

  // The history comes from Najem's own database and shows even while the GPU server is away.
  useEffect(() => {
    call<{ jobs: MediaJob[] }>(`/api/media/jobs?kind=${kind}`).then(list => setJobs(list.jobs)).catch(failure => setNote({ ok: false, text: messageOf(failure) }));
    call<MediaCapabilities>('/api/media/capabilities').then(setCaps).catch(failure => setNote({ ok: false, text: messageOf(failure) }));
  }, [kind]);

  // Follow unfinished requests; they keep going on the server if the page is closed or refreshed.
  const active = jobs.some(job => ACTIVE.includes(job.status));
  useEffect(() => {
    if (!active) return;
    const timer = window.setInterval(() => {
      call<{ jobs: MediaJob[] }>(`/api/media/jobs?kind=${kind}`).then(list => setJobs(list.jobs)).catch(() => null);
      tick(n => n + 1);
    }, 4000);
    return () => window.clearInterval(timer);
  }, [active, kind]);

  const ready = caps ? (kind === 'image' ? caps.image.ready : caps.video.ready) : false;
  const options = kind === 'image' ? caps?.image.aspects ?? [] : caps?.video.aspects ?? [];
  const size = kind === 'video' ? caps?.video.sizes?.[aspect]?.[quality] : null;
  const usage = caps?.usage;
  const used = kind === 'image' ? usage?.images_today : usage?.videos_today;
  const limit = kind === 'image' ? usage?.images_limit : usage?.videos_limit;
  const uploadPreview = useMemo(() => (upload ? URL.createObjectURL(upload) : null), [upload]);
  useEffect(() => () => { if (uploadPreview) URL.revokeObjectURL(uploadPreview); }, [uploadPreview]);

  function pick(list: FileList | null) {
    const file = list?.[0];
    if (!file) return;
    if (!MEDIA_INPUT_TYPES.includes(file.type)) return setNote({ ok: false, text: t('الصور المقبولة: PNG وJPEG وWebP.', 'Accepted images: PNG, JPEG and WebP.') });
    if (file.size > MEDIA_INPUT_MAX_BYTES) return setNote({ ok: false, text: t('الحد الأقصى للصورة 10 ميغابايت.', 'Images can be up to 10 MB.') });
    setNote(null);
    setSource(null);
    setUpload(file);
  }

  async function generate() {
    if (sending) return;
    if (prompt.trim().length < 3) return setNote({ ok: false, text: t('اكتب وصفاً لما تريد توليده.', 'Describe what you want to generate.') });
    if (kind === 'video' && mode === 'image' && !upload && !source) return setNote({ ok: false, text: t('ارفع صورة لتحريكها.', 'Upload an image to animate.') });
    setSending(true);
    setNote(null);
    // One key per press: a retried or doubled request returns the same job instead of a second one.
    pending.current ??= newKey();
    const body = new FormData();
    body.set('kind', kind);
    body.set('prompt', prompt.trim());
    body.set('aspect', aspect);
    body.set('idempotency_key', pending.current);
    if (kind === 'video') {
      body.set('quality', quality);
      body.set('duration', String(duration));
      body.set('mode', mode);
      if (mode === 'image' && upload) body.set('image', upload);
      else if (mode === 'image' && source) body.set('source_job', source);
    }
    const response = await fetch('/api/media/jobs', { method: 'POST', body }).catch(() => null);
    const data = await response?.json().catch(() => null);
    setSending(false);
    if (response?.ok && data) {
      pending.current = null;
      setJobs(previous => [data as MediaJob, ...previous.filter(job => job.id !== data.id)]);
      setNote({ ok: true, text: t('أُرسل الطلب. يمكنك مغادرة الصفحة والعودة لاحقاً، فالنتيجة تُحفظ في سجلك.', 'Request sent. You can leave and come back; the result is kept in your history.') });
      call<MediaCapabilities>('/api/media/capabilities').then(setCaps).catch(() => null);
    } else {
      // A refusal ends this press; a lost connection keeps the key so a retry cannot double the job.
      if (response) pending.current = null;
      setNote({ ok: false, text: data?.error ?? t('تعذر إرسال الطلب. حاول مرة أخرى.', 'The request could not be sent. Please try again.') });
    }
  }

  const title = kind === 'image' ? 'Image' : 'Video';
  const Icon = kind === 'image' ? ImageIcon : Clapperboard;

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-2">
        <h1 className="flex items-center gap-3 text-2xl font-semibold">
          <Icon className="h-6 w-6 text-accent" aria-hidden />
          <span dir="ltr">{title}</span>
        </h1>
        <p className="max-w-2xl text-sm leading-7 text-mist">
          {kind === 'image'
            ? t('صف الصورة التي تريدها، ويولّدها نجم على خادمه الخاص. لا يُرسل وصفك إلى أي مزوّد توليد خارجي.', 'Describe the image you want and Najem generates it on its own server. Your description is not sent to any outside generation provider.')
            : t('صف المشهد، أو ارفع صورة ليحرّكها نجم، ويُولَّد الفيديو على خادم نجم الخاص. لا يُرسل وصفك ولا صورتك إلى أي مزوّد توليد خارجي.', 'Describe the scene or upload an image to animate; the video is generated on Najem’s own server. Neither your description nor your image goes to an outside generation provider.')}
        </p>
      </header>

      {caps && !caps.available && (
        <NeuroCard inset className="text-sm leading-7">
          {caps.reason === 'not_configured'
            ? t('خدمة التوليد لم تُفعَّل بعد على خوادم نجم. ستظهر هنا حالما يجهزها فريق نجم.', 'Generation is not set up on Najem’s servers yet. It will appear here as soon as the Najem team turns it on.')
            : t('تعذر الوصول إلى خادم التوليد الآن. سجلّك محفوظ، وحاول بعد قليل.', 'The generation server can’t be reached right now. Your history is safe; try again shortly.')}
        </NeuroCard>
      )}
      {caps?.available && !ready && (
        <NeuroCard inset className="text-sm leading-7">
          {t('النموذج يُجهَّز على خادم التوليد ولم يصبح جاهزاً بعد.', 'The model is still being set up on the generation server.')}
        </NeuroCard>
      )}

      <NeuroCard className="flex flex-col gap-5">
        {kind === 'video' && (
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 text-sm font-semibold">{t('طريقة التوليد', 'How to generate')}</legend>
            <div className="flex flex-wrap gap-2">
              <NeuroButton active={mode === 'text'} onClick={() => setMode('text')}>{t('من النص', 'From text')}</NeuroButton>
              <NeuroButton active={mode === 'image'} onClick={() => setMode('image')}>{t('تحريك صورة', 'Animate an image')}</NeuroButton>
            </div>
          </fieldset>
        )}

        {kind === 'video' && mode === 'image' && (
          <div className="flex flex-wrap items-center gap-4">
            {(uploadPreview || source) && (
              <div className="relative">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={uploadPreview ?? `/api/media/jobs/${source}/file`} alt={t('الصورة التي ستُحرَّك', 'The image to animate')} className="h-28 w-auto max-w-[12rem] rounded-2xl object-cover shadow-raised-sm" />
                <button type="button" onClick={() => { setUpload(null); setSource(null); }} className="absolute -end-2 -top-2 flex h-7 w-7 items-center justify-center rounded-full bg-night text-mist shadow-raised-sm hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent" aria-label={t('إزالة الصورة', 'Remove the image')}>
                  <X className="h-4 w-4" aria-hidden />
                </button>
              </div>
            )}
            <NeuroButton onClick={() => picker.current?.click()}>
              <Upload className="h-4 w-4" aria-hidden />
              {uploadPreview || source ? t('صورة أخرى', 'Another image') : t('ارفع صورة', 'Upload an image')}
            </NeuroButton>
            <span className="text-xs text-mist">{t('PNG أو JPEG أو WebP، حتى 10 ميغابايت. تصبح الصورة أول لقطة في الفيديو.', 'PNG, JPEG or WebP up to 10 MB. It becomes the first frame.')}</span>
            <input ref={picker} type="file" accept={MEDIA_INPUT_TYPES.join(',')} className="sr-only" tabIndex={-1} aria-hidden onChange={event => { pick(event.target.files); event.target.value = ''; }} />
          </div>
        )}

        <label className="flex flex-col gap-2">
          <span className="text-sm font-semibold">{kind === 'image' ? t('وصف الصورة', 'Describe the image') : t('وصف المشهد', 'Describe the scene')}</span>
          <NeuroTextarea
            rows={4}
            maxLength={2000}
            dir="auto"
            value={prompt}
            onChange={event => setPrompt(event.target.value)}
            placeholder={kind === 'image' ? t('مثال: صقر يحلّق فوق خور دبي عند الفجر، إضاءة ذهبية ناعمة', 'e.g. A falcon over Dubai Creek at dawn, soft golden light') : t('مثال: الكاميرا تتقدّم ببطء نحو مركب شراعي في الخور، والماء يلمع', 'e.g. The camera slowly moves towards a dhow on the creek, the water shimmering')}
          />
          <span className="text-xs leading-6 text-mist">
            {kind === 'image'
              ? t('الوصف بالإنجليزية يعطي أدق النتائج، والنموذج لا يكتب نصوصاً عربية داخل الصورة.', 'English descriptions give the most accurate results; the model can’t write Arabic text inside images.')
              : t('الوصف بالإنجليزية يعطي أدق النتائج: صف الحركة والكاميرا والإضاءة.', 'English descriptions work best: describe the motion, camera and light.')}
          </span>
        </label>

        <div className="grid gap-4 sm:grid-cols-3">
          <label className="flex flex-col gap-2 text-sm">
            <span className="font-semibold">{t('الأبعاد', 'Shape')}</span>
            <select value={aspect} onChange={event => setAspect(event.target.value)} className="min-h-10 rounded-[14px] bg-night/60 px-3 text-ink shadow-well focus:outline-none focus-visible:ring-2 focus-visible:ring-accent">
              {options.map(option => <option key={option} value={option}>{t(...(ASPECT[option] ?? [option, option]))}</option>)}
            </select>
          </label>
          {kind === 'video' && (
            <>
              <label className="flex flex-col gap-2 text-sm">
                <span className="font-semibold">{t('الجودة', 'Quality')}</span>
                <select value={quality} onChange={event => setQuality(event.target.value)} className="min-h-10 rounded-[14px] bg-night/60 px-3 text-ink shadow-well focus:outline-none focus-visible:ring-2 focus-visible:ring-accent">
                  {(caps?.video.qualities ?? []).map(option => <option key={option} value={option}>{t(...(QUALITY[option] ?? [option, option]))}</option>)}
                </select>
              </label>
              <label className="flex flex-col gap-2 text-sm">
                <span className="font-semibold">{t('المدة', 'Length')}</span>
                <select value={duration} onChange={event => setDuration(Number(event.target.value))} className="min-h-10 rounded-[14px] bg-night/60 px-3 text-ink shadow-well focus:outline-none focus-visible:ring-2 focus-visible:ring-accent">
                  {(caps?.video.durations ?? []).map(option => <option key={option} value={option}>{t(secondsAr(option), `${option} seconds`)}</option>)}
                </select>
              </label>
            </>
          )}
        </div>
        {size && <p className="text-xs text-mist" dir="ltr">{size.width}×{size.height} · {caps?.video.frame_rate} fps</p>}

        <div className="flex flex-wrap items-center gap-3">
          <NeuroButton tone="primary" onClick={() => void generate()} disabled={!ready || sending}>
            {sending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Icon className="h-4 w-4" aria-hidden />}
            {kind === 'image' ? t('ولّد الصورة', 'Generate image') : t('ولّد الفيديو', 'Generate video')}
          </NeuroButton>
          {limit != null && used != null && (
            <span className="text-xs tabular-nums text-mist">{t(`اليوم: ${used} من ${limit}`, `Today: ${used} of ${limit}`)}</span>
          )}
        </div>
        <div role="status" aria-live="polite" className={cn('text-sm leading-7', note?.ok ? 'text-accent' : 'text-red-300')}>{note?.text ?? ''}</div>
      </NeuroCard>

      <section aria-labelledby="media-history" className="flex flex-col gap-3">
        <h2 id="media-history" className="text-lg font-semibold">{t('سجلّك', 'Your history')}</h2>
        {jobs.length === 0 && <p className="text-sm text-mist">{t('لا توجد طلبات بعد.', 'No requests yet.')}</p>}
        <ul className="grid gap-4 md:grid-cols-2">
          {jobs.map(job => (
            <li key={job.id}>
              <NeuroCard className="flex h-full flex-col gap-3">
                <div className="flex items-center gap-2">
                  <NeuroPill tone={job.status === 'completed' ? 'success' : job.status === 'failed' ? 'danger' : 'info'}>
                    {ACTIVE.includes(job.status) && <Loader2 className="h-3 w-3 animate-spin motion-reduce:animate-none" aria-hidden />}
                    {statusText(job, t)}
                  </NeuroPill>
                  <span className="min-w-0 flex-1" />
                  {(job.started_at || job.status === 'queued') && (
                    <span className="shrink-0 text-xs tabular-nums text-mist" dir="ltr" title={t('الوقت منذ بدء التوليد', 'Time since generation started')}>
                      {minutes(job.started_at, job.finished_at, en)}
                    </span>
                  )}
                </div>
                <p className="line-clamp-3 text-sm leading-7" dir="auto">{job.prompt}</p>
                <p className="text-xs text-mist">
                  {[t(...(ASPECT[job.aspect ?? ''] ?? ['', ''])), job.quality ? t(...(QUALITY[job.quality] ?? ['', ''])) : '', job.duration ? t(secondsAr(job.duration), `${job.duration} s`) : '', job.mode === 'image' ? t('من صورة', 'from an image') : '']
                    .filter(Boolean).join(t('، ', ', '))}
                </p>

                {job.has_file && (job.kind === 'image'
                  // eslint-disable-next-line @next/next/no-img-element
                  ? <img src={`/api/media/jobs/${job.id}/file`} alt={job.prompt} loading="lazy" className="w-full rounded-2xl bg-night/40 object-contain shadow-well" />
                  : <video src={`/api/media/jobs/${job.id}/file`} controls playsInline preload="metadata" className="w-full rounded-2xl bg-black shadow-well" />)}
                {job.status === 'failed' && <p className="text-sm leading-7 text-red-300">{errorText(job.error, t)}</p>}

                <div className="mt-auto flex flex-wrap gap-2">
                  {job.has_file && (
                    <a href={`/api/media/jobs/${job.id}/file?download=1`} className="inline-flex min-h-10 items-center gap-2 rounded-[14px] bg-glass px-4 text-sm font-semibold text-ink/85 shadow-raised-sm hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">
                      <Download className="h-4 w-4" aria-hidden />{t('تنزيل', 'Download')}
                    </a>
                  )}
                  {job.has_file && job.kind === 'image' && (
                    <Link href={`/${locale}/video?from=${job.id}`} className="inline-flex min-h-10 items-center gap-2 rounded-[14px] bg-glass px-4 text-sm font-semibold text-ink/85 shadow-raised-sm hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">
                      <Clapperboard className="h-4 w-4" aria-hidden />{t('تحويل إلى فيديو', 'Turn into video')}
                    </Link>
                  )}
                  {job.status === 'failed' && (
                    <NeuroButton onClick={() => { setPrompt(job.prompt); window.scrollTo({ top: 0 }); }}>
                      <RotateCcw className="h-4 w-4" aria-hidden />{t('استخدم الوصف مجدداً', 'Reuse the description')}
                    </NeuroButton>
                  )}
                </div>
              </NeuroCard>
            </li>
          ))}
        </ul>
      </section>

      {caps?.server && (
        <p className="text-xs leading-6 text-mist" dir="ltr">
          Admin · engine {caps.server.engine} · {caps.server.models?.video?.name} ({caps.server.models?.video?.code}) · {caps.server.models?.image?.name} · GPU {caps.server.gpu ? `${caps.server.gpu.name} ${Math.round(caps.server.gpu.memory_total_mb / 1024)} GB` : 'none'} · active {caps.server.active_jobs}
        </p>
      )}
    </div>
  );
}
