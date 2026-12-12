'use client';

import { useCallback, useEffect, useState } from 'react';
import { Loader2, Mic, Play, Send, Square } from 'lucide-react';
import { NeuroButton, NeuroCard, NeuroInput, NeuroPill } from '@/components/neuromorphic/NeuroPrimitives';
import { messageOf } from '@/lib/api/call';
import { fmtDate, ws } from '@/lib/workspace/client';
import { cn } from '@/lib/utils';
import { Field, Note, PageHead, selectClass, useWsT, type T } from './ui';

type Run = { id: number; trigger: string; status: string; steps: { step: string; status: string; message?: string | null }[] | null; created: { type: string; text?: string }[] | null; error: string | null; created_at: string };
type Automation = {
  key: string; title_ar: string; title_en: string; description_ar: string; role: string; triggers: string[];
  enabled: boolean; zero_api: boolean; settings: Record<string, unknown>; needs_engines: string[]; last_run_at: string | null; runs: Run[];
};
type Tool = { name: string; label_ar: string; label_en: string; roles: string[]; cost: string; allowed: boolean; requires: string[] };
type Catalog = { roles: Record<string, { ar: string; en: string } | string>; tools: Tool[] };

const statusTone = (s: string) => (s === 'completed' ? 'success' : s === 'partial' ? 'warning' : s === 'failed' ? 'danger' : 'neutral') as 'success' | 'warning' | 'danger' | 'neutral';
const statusLabel = (s: string, t: T) => ({ completed: t('اكتمل', 'Done'), partial: t('جزئي', 'Partial'), failed: t('تعذّر', 'Failed'), running: t('يعمل', 'Running') })[s] ?? s;
const engineLabel = (e: string, t: T) => ({ transcription: t('محرك التفريغ', 'transcription engine'), speech: t('محرك الصوت', 'speech engine'), gpu: t('خادم الرسوميات', 'GPU server') })[e] ?? e;
const costLabel = (c: string, t: T) => ({ code: t('بلا تكلفة', 'Free'), hosting: t('ضمن الاستضافة', 'Hosting'), compute: t('معالجة على الخادم', 'Server compute'), api: t('خدمة مدفوعة', 'Paid API') })[c] ?? c;

/** The six automations, each owned by one agent, plus the voice command door and the tool map. */
export function AutomationsApp() {
  const { t, en } = useWsT();
  const [list, setList] = useState<Automation[]>([]);
  const [canManage, setCanManage] = useState(false);
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [command, setCommand] = useState('');
  const [listening, setListening] = useState<MediaRecorder | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    const [a, c] = await Promise.all([ws<{ automations: Automation[]; can_manage: boolean }>('automations'), ws<Catalog>('tools/catalog')]);
    setList(a.automations); setCanManage(a.can_manage); setCatalog(c);
  }, []);
  useEffect(() => { load().catch((e) => setNote({ ok: false, text: messageOf(e) })); }, [load]);

  const act = async (key: string, work: () => Promise<unknown>, done: string) => {
    setBusy(key); setNote(null);
    try { await work(); setNote({ ok: true, text: done }); await load(); } catch (e) { setNote({ ok: false, text: messageOf(e) }); }
    setBusy(null);
  };
  const save = (a: Automation, body: Record<string, unknown>) => act(a.key, () => ws(`automations/${a.key}`, 'PUT', body), t('حُفظ.', 'Saved.'));

  const roleName = (r: string) => {
    const v = catalog?.roles[r];
    return typeof v === 'string' ? v : v ? (en ? v.en : v.ar) : r;
  };

  // A spoken command: a short voice recording, transcribed on the server, then acted on.
  const speak = async () => {
    if (listening) { listening.stop(); return; }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const parts: Blob[] = [];
      const recorder = new MediaRecorder(stream);
      recorder.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); };
      recorder.onstop = () => void act('voice', async () => {
        stream.getTracks().forEach((tr) => tr.stop());
        setListening(null);
        const blob = new Blob(parts, { type: recorder.mimeType || 'audio/webm' });
        const made = await ws<{ id: string }>('recordings', 'POST', { title: t('أمر صوتي', 'Voice command'), kind: 'audio', mime: blob.type, transcribe: false });
        const up = await fetch(`/api/ws/recordings/${made.id}/chunks/0`, { method: 'PUT', headers: { 'Content-Type': 'application/octet-stream' }, body: blob });
        if (!up.ok) throw new Error((await up.json().catch(() => null))?.error ?? t('تعذّر رفع التسجيل.', 'Upload failed.'));
        await ws(`recordings/${made.id}/complete`, 'POST', {});
        await ws('voice-command', 'POST', { recording: made.id });
      }, t('سُمع الأمر. يصلك الرد في التنبيهات بعد التفريغ.', 'Heard. The reply arrives in your notifications after transcription.'));
      recorder.start();
      setListening(recorder);
      setTimeout(() => { if (recorder.state === 'recording') recorder.stop(); }, 30000);
    } catch { setNote({ ok: false, text: t('لم يُسمح باستخدام الميكروفون.', 'Microphone access was not allowed.') }); }
  };

  const voiceOn = list.find((a) => a.key === 'voice_command')?.enabled;

  return (
    <div className="flex flex-col gap-5">
      <PageHead title={t('الأتمتة والوكلاء', 'Automations and agents')} lead={t('كل أتمتة يملكها وكيل مختص وتعمل بأدوات مساحة العمل نفسها. تعمل افتراضياً بلا أي خدمة مدفوعة، ويُسجَّل كل إجراء.', 'Each automation belongs to one specialist agent and works through the same workspace tools. By default none of them uses a paid service, and every action is logged.')} />
      <Note note={note} />

      <NeuroCard className="flex flex-col gap-3">
        <h2 className="font-semibold">{t('أمر صوتي أو نصي', 'Voice or text command')}</h2>
        <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); if (command.trim()) void act('voice', async () => { await ws('voice-command', 'POST', { text: command.trim() }); setCommand(''); }, t('نُفّذ الأمر. الرد في التنبيهات.', 'Done. The reply is in your notifications.')); }}>
          <NeuroInput className="min-w-[16rem] flex-1" value={command} onChange={(e) => setCommand(e.target.value)} disabled={!voiceOn} aria-label={t('الأمر', 'Command')}
            placeholder={t('أنشئ مهمة مراجعة العقد غداً · ما مهامي؟ · مواعيد اليوم · تقرير التقدم', 'Create task review the contract tomorrow · my tasks · today’s meetings · progress report')} />
          <NeuroButton type="submit" tone="primary" disabled={!voiceOn || busy === 'voice'}><Send className="h-4 w-4" aria-hidden />{t('نفّذ', 'Run')}</NeuroButton>
          <NeuroButton disabled={!voiceOn || (busy === 'voice' && !listening)} onClick={() => void speak()} aria-label={listening ? t('إنهاء الاستماع', 'Stop listening') : t('قل الأمر', 'Say it')}>
            {listening ? <Square className="h-4 w-4" aria-hidden /> : <Mic className="h-4 w-4" aria-hidden />}{listening ? t('إنهاء', 'Stop') : t('تحدّث', 'Speak')}
          </NeuroButton>
        </form>
        {!voiceOn && <p className="text-xs text-mist">{t('فعّل «من الأمر الصوتي إلى إجراء» أدناه أولاً.', 'Turn on “Voice command to action” below first.')}</p>}
      </NeuroCard>

      <div className="grid gap-4 lg:grid-cols-2">
        {list.map((a) => (
          <NeuroCard key={a.key} className="flex flex-col gap-3">
            <div className="flex items-start gap-3">
              <div className="min-w-0 flex-1">
                <h3 className="font-semibold">{en ? a.title_en : a.title_ar}</h3>
                <p className="text-xs text-mist">{t('الوكيل:', 'Agent:')} {roleName(a.role)}</p>
              </div>
              <label className="flex shrink-0 items-center gap-2 text-sm">
                <input type="checkbox" role="switch" aria-label={en ? a.title_en : a.title_ar} checked={a.enabled} disabled={!canManage || busy === a.key} onChange={(e) => void save(a, { enabled: e.target.checked })} />
                {a.enabled ? t('مفعّلة', 'On') : t('متوقفة', 'Off')}
              </label>
            </div>
            <p className="text-sm leading-7">{a.description_ar}</p>
            <div className="flex flex-wrap gap-1.5">
              <NeuroPill tone={a.zero_api ? 'success' : 'warning'}>{a.zero_api ? t('بلا خدمات مدفوعة', 'No paid services') : t('يُسمح بخدمة مدفوعة', 'Paid service allowed')}</NeuroPill>
              {a.needs_engines.map((e) => <NeuroPill key={e} tone="warning">{t('يحتاج', 'Needs')} {engineLabel(e, t)}</NeuroPill>)}
            </div>
            {canManage && Object.keys(a.settings).length > 0 && (
              <div className="grid gap-2 sm:grid-cols-2">
                {Object.entries(a.settings).map(([k, v]) => typeof v === 'boolean' ? (
                  <label key={k} className="flex items-center gap-2 text-sm">
                    <input type="checkbox" checked={v} onChange={(e) => void save(a, { settings: { [k]: e.target.checked } })} />{settingLabel(k, t)}
                  </label>
                ) : k === 'hour' || k === 'report_weekday' ? (
                  <Field key={k} label={settingLabel(k, t)}>
                    <select className={selectClass} value={String(v)} onChange={(e) => void save(a, { settings: { [k]: Number(e.target.value) } })}>
                      {(k === 'hour' ? Array.from({ length: 24 }, (_, h) => [h, `${h}:00`]) : [[0, t('الأحد', 'Sunday')], [1, t('الاثنين', 'Monday')], [2, t('الثلاثاء', 'Tuesday')], [3, t('الأربعاء', 'Wednesday')], [4, t('الخميس', 'Thursday')], [5, t('الجمعة', 'Friday')], [6, t('السبت', 'Saturday')]])
                        .map(([val, label]) => <option key={val} value={val}>{label}</option>)}
                    </select>
                  </Field>
                ) : (
                  <Field key={k} label={settingLabel(k, t)}>
                    <NeuroInput defaultValue={(v as string) ?? ''} onBlur={(e) => { if (e.target.value !== (v ?? '')) void save(a, { settings: { [k]: e.target.value || null } }); }} />
                  </Field>
                ))}
              </div>
            )}
            {a.enabled && a.key === 'project_followup' && (
              <NeuroButton className="self-start" disabled={busy === a.key} onClick={() => void act(a.key, () => ws(`automations/${a.key}/run`, 'POST', {}), t('شُغّلت المتابعة الآن.', 'Follow-up ran now.'))}>
                {busy === a.key ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Play className="h-4 w-4" aria-hidden />}{t('شغّل الآن', 'Run now')}
              </NeuroButton>
            )}
            {a.runs.length > 0 && (
              <details className="text-sm">
                <summary className="cursor-pointer text-mist">{t('آخر التشغيلات', 'Recent runs')} · {fmtDate(a.last_run_at, en)}</summary>
                <ul className="mt-2 flex flex-col gap-2">
                  {a.runs.map((r) => (
                    <li key={r.id} className="rounded-[12px] p-2 shadow-well">
                      <div className="flex items-center gap-2"><NeuroPill tone={statusTone(r.status)}>{statusLabel(r.status, t)}</NeuroPill><span className="text-xs text-mist">{fmtDate(r.created_at, en)}</span></div>
                      <ul className="mt-1 text-xs leading-6">
                        {(r.steps ?? []).map((s, i) => <li key={i} className={cn(s.status === 'error' && 'text-red-300', s.status === 'skipped' && 'text-mist')}>• {s.step}{s.message ? ` — ${s.message}` : ''}</li>)}
                        {(r.created ?? []).filter((c) => c.type === 'reply').map((c, i) => <li key={`r${i}`} className="text-accent">↩ {c.text}</li>)}
                      </ul>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </NeuroCard>
        ))}
      </div>

      {catalog && (
        <NeuroCard>
          <h2 className="mb-3 font-semibold">{t('الأدوات التي يستخدمها الوكلاء', 'Tools the agents use')}</h2>
          <div className="relative overflow-x-auto">
            <table className="w-full min-w-[36rem] text-sm">
              <thead><tr className="border-b border-tint/10 text-mist"><th className="py-2 text-start font-medium">{t('الأداة', 'Tool')}</th><th className="text-start font-medium">{t('الوكلاء', 'Agents')}</th><th className="text-start font-medium">{t('التكلفة', 'Cost')}</th><th className="text-start font-medium">{t('الحالة', 'Status')}</th></tr></thead>
              <tbody>
                {catalog.tools.map((tool) => (
                  <tr key={tool.name} className="border-b border-tint/5">
                    <td className="py-2">{en ? tool.label_en : tool.label_ar}</td>
                    <td className="text-xs text-mist">{tool.roles.map(roleName).join('، ')}</td>
                    <td className="text-xs">{costLabel(tool.cost, t)}</td>
                    <td>{tool.allowed ? <NeuroPill tone="success">{t('متاحة', 'Ready')}</NeuroPill> : <NeuroPill tone="warning">{tool.requires.length ? t('تحتاج إعداد المحرك', 'Engine setup needed') : t('غير متاحة لدورك', 'Not for your role')}</NeuroPill>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </NeuroCard>
      )}
    </div>
  );
}

function settingLabel(key: string, t: T): string {
  return ({
    project: t('المشروع الذي تُضاف إليه المهام', 'Project for the tasks'), create_tasks: t('أنشئ مهام من المحضر', 'Create tasks from the minutes'),
    prep_task: t('مهمة تحضير قبل الاجتماع', 'Preparation task before the meeting'), tag: t('الوسم الذي يُطلق التحويل', 'Tag that starts it'),
    voice: t('الصوت (ar أو en)', 'Voice (ar or en)'), image: t('غلاف مصوّر (يحتاج خادم الرسوميات)', 'Cover image (needs the GPU server)'),
    hour: t('ساعة المتابعة اليومية (توقيت الإمارات)', 'Daily follow-up hour (UAE time)'), report_weekday: t('يوم التقرير الأسبوعي', 'Weekly report day'),
    chat_grounding: t('اجعل نجم بوت يجيب من مستندات الفريق', 'Let Najem Bot answer from team documents'),
  })[key] ?? key;
}
