'use client';

import { useEffect, useState } from 'react';
import { Check, Copy, KeyRound, Loader2, Plug, RefreshCw, Send, Trash2, Webhook } from 'lucide-react';
import { AssistantGuides } from '@/components/account/AssistantGuides';
import { NeuroButton, NeuroCard, NeuroInput, NeuroPill } from '@/components/neuromorphic/NeuroPrimitives';
import { call, messageOf } from '@/lib/api/call';
import { useT } from '@/lib/useT';

type Access = 'read' | 'run' | 'approve';
type ApiKey = { id: number; name: string; prefix: string; access?: Access; last_used_at: string | null; created_at: string | null };

const ACCESS: Record<Access, { ar: string; en: string }> = {
  read: { ar: 'قراءة فقط', en: 'Read only' },
  run: { ar: 'قراءة وتشغيل', en: 'Read and run' },
  approve: { ar: 'تشغيل واعتماد', en: 'Run and approve' },
};
const SELECT = 'min-h-10 rounded-[14px] bg-night/60 px-3 py-2 text-sm text-ink shadow-well focus:outline-none focus-visible:ring-2 focus-visible:ring-accent';
type State = { keys: ApiKey[]; max_keys: number; webhook: { url: string | null; has_secret: boolean } };
type Note = { ok: boolean; text: string } | null;

/** Copies a value and says so for two seconds. */
function CopyButton({ value, label }: { value: string; label: string }) {
  const t = useT();
  const [done, setDone] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setDone(true);
      setTimeout(() => setDone(false), 2000);
    } catch {
      /* the value stays selectable on screen */
    }
  }
  return (
    <NeuroButton onClick={copy} className="shrink-0 px-3" aria-label={label} title={label}>
      {done ? <Check className="h-4 w-4 text-emerald-300" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />}
      <span className="hidden sm:inline">{done ? t('نُسخ', 'Copied') : t('انسخ', 'Copy')}</span>
    </NeuroButton>
  );
}

/** A value to copy, such as an address or a key, shown left to right. */
function Field({ value, label, secret }: { value: string; label: string; secret?: boolean }) {
  return (
    <div className="flex min-w-0 items-center gap-2">
      <code dir="ltr" className={`relative min-w-0 flex-1 overflow-x-auto whitespace-nowrap rounded-xl bg-night/40 px-3 py-2 text-start text-xs shadow-well ${secret ? 'text-gold' : 'text-ink'}`}>
        {value}
      </code>
      <CopyButton value={value} label={label} />
    </div>
  );
}

function Section({ icon, title, intro, children }: { icon: React.ReactNode; title: string; intro: string; children: React.ReactNode }) {
  return (
    <section className="flex min-w-0 flex-col gap-3 rounded-2xl p-3 shadow-raised-sm sm:p-4">
      <h3 className="flex items-center gap-2 font-semibold">{icon}{title}</h3>
      <p className="text-sm leading-7 text-mist">{intro}</p>
      {children}
    </section>
  );
}

const when = (iso: string | null, locale: string) =>
  iso ? new Date(iso).toLocaleString(locale === 'en' ? 'en-GB' : 'ar-AE', { dateStyle: 'medium', timeStyle: 'short' }) : null;

/**
 * Settings → Connect Najem: personal keys, then the three ways in: the MCP server (Claude, ChatGPT,
 * Gemini and any MCP app, on the phone too), the REST API (OpenAPI, for GPT actions, Zapier, Make, n8n,
 * or a mobile app), and a webhook that posts every run's result to the user's own address.
 */
export function NajemConnect({ locale }: { locale: string }) {
  const t = useT();
  const [origin, setOrigin] = useState('https://najemai.ae');
  const [state, setState] = useState<State | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [access, setAccess] = useState<Access>('run');
  const [fresh, setFresh] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [keyNote, setKeyNote] = useState<Note>(null);
  const [hookUrl, setHookUrl] = useState('');
  const [secret, setSecret] = useState<string | null>(null);
  const [hookNote, setHookNote] = useState<Note>(null);

  useEffect(() => {
    setOrigin(window.location.origin);
    call<State>('/api/account/connect')
      .then(data => {
        setState(data);
        setHookUrl(data.webhook.url ?? '');
      })
      .catch(failure => setLoadError(messageOf(failure)));
  }, []);

  const mcpUrl = `${origin}/api/mcp`;
  const apiBase = `${origin}/api/public/v1`;
  const personalMcp = fresh ? `${mcpUrl}/${fresh}` : null;
  const shownKey = fresh ?? 'nj_…';

  async function createKey(event: React.FormEvent) {
    event.preventDefault();
    setBusy('create');
    setKeyNote(null);
    try {
      const result = await call<{ key: string; state: State }>('/api/account/connect/keys', 'POST', { name: name.trim() || t('مفتاح نجم', 'Najem key'), access });
      setFresh(result.key);
      setState(result.state);
      setName('');
    } catch (failure) {
      setKeyNote({ ok: false, text: messageOf(failure) });
    } finally {
      setBusy(null);
    }
  }

  async function revoke(key: ApiKey) {
    if (!window.confirm(t(`إلغاء «${key.name}»؟ أي تطبيق يستخدمه سيتوقف فوراً.`, `Revoke “${key.name}”? Any app using it stops at once.`))) return;
    setBusy(`revoke-${key.id}`);
    setKeyNote(null);
    try {
      setState(await call<State>(`/api/account/connect/keys/${key.id}`, 'DELETE'));
      if (fresh?.startsWith(key.prefix)) setFresh(null);
      setKeyNote({ ok: true, text: t('أُلغي المفتاح.', 'Key revoked.') });
    } catch (failure) {
      setKeyNote({ ok: false, text: messageOf(failure) });
    } finally {
      setBusy(null);
    }
  }

  async function saveHook(event: React.FormEvent) {
    event.preventDefault();
    setBusy('hook');
    setHookNote(null);
    try {
      const result = await call<{ state: State; secret: string | null }>('/api/account/connect/webhook', 'PUT', { url: hookUrl.trim() || null });
      setState(result.state);
      setHookUrl(result.state.webhook.url ?? '');
      if (result.secret) setSecret(result.secret);
      setHookNote({ ok: true, text: result.state.webhook.url ? t('حُفظ الرابط. ستصله نتيجة كل تشغيل.', 'Saved. Every run’s result will be posted to it.') : t('أُوقف الإرسال.', 'Sending stopped.') });
    } catch (failure) {
      setHookNote({ ok: false, text: messageOf(failure) });
    } finally {
      setBusy(null);
    }
  }

  async function testHook() {
    setBusy('test');
    setHookNote(null);
    try {
      const result = await call<{ status: string; message: string }>('/api/account/connect/webhook/test', 'POST', {});
      setHookNote({ ok: result.status === 'sent', text: result.message });
    } catch (failure) {
      setHookNote({ ok: false, text: messageOf(failure) });
    } finally {
      setBusy(null);
    }
  }

  async function rotate() {
    if (!window.confirm(t('إنشاء سر توقيع جديد؟ السر القديم يتوقف فوراً.', 'Create a new signing secret? The old one stops at once.'))) return;
    setBusy('rotate');
    try {
      const result = await call<{ state: State; secret: string }>('/api/account/connect/webhook/secret', 'POST', {});
      setState(result.state);
      setSecret(result.secret);
    } catch (failure) {
      setHookNote({ ok: false, text: messageOf(failure) });
    } finally {
      setBusy(null);
    }
  }

  const curl = `curl -X POST ${apiBase}/ask \\
  -H "Authorization: Bearer ${shownKey}" \\
  -H "Content-Type: application/json" \\
  -d '{"question":"ما نسبة ضريبة القيمة المضافة في الإمارات؟"}'`;

  const hookSaved = Boolean(state?.webhook.url);

  return (
    <NeuroCard id="connect" className="flex scroll-mt-24 flex-col gap-4 p-3 sm:p-5">
      <div>
        <h2 className="flex items-center gap-2 text-lg font-semibold"><Plug className="h-5 w-5 text-accent" aria-hidden />{t('طريقة ربط نجم', 'Connect Najem')}</h2>
        <p className="mt-2 text-sm leading-7 text-mist">
          {t(
            'اربط نجم بأي مساعد ذكاء اصطناعي أو تطبيق، على الجوال أو الكمبيوتر: Claude وChatGPT وGemini وGrok وMuse وغيرها عبر MCP، وأي تطبيق أو أداة أتمتة عبر API، واستقبل نتيجة كل تشغيل على رابطك عبر Webhook. الطرق الثلاث تعمل بمفتاح نجم الشخصي.',
            'Connect Najem to any AI assistant or app, on your phone or computer: Claude, ChatGPT, Gemini, Grok, Muse and others through MCP, any app or automation tool through the API, and every run’s result posted to your own address by webhook. All three use your personal Najem key.',
          )}
        </p>
      </div>

      {loadError && <p role="alert" className="text-sm text-red-300">{loadError}</p>}

      <Section
        icon={<KeyRound className="h-4 w-4 text-accent" aria-hidden />}
        title={t('١. مفاتيح الربط', '1. Connection keys')}
        intro={t(
          'أنشئ مفتاحاً لكل تطبيق، حتى تلغيه وحده عند الحاجة. يظهر المفتاح مرة واحدة فقط، ومن يملكه يتصرف باسمك في نجم، فاحفظه كما تحفظ كلمة المرور.',
          'Create one key per app, so you can revoke it alone. A key is shown once only, and whoever holds it acts as you in Najem: keep it like a password.',
        )}
      >
        <form onSubmit={createKey} className="flex flex-col gap-2 sm:flex-row">
          <NeuroInput
            value={name}
            onChange={event => setName(event.target.value)}
            maxLength={80}
            placeholder={t('اسم المفتاح، مثل: Claude على الجوال', 'Key name, e.g. Claude on my phone')}
            aria-label={t('اسم المفتاح', 'Key name')}
            className="min-w-0 flex-1"
          />
          <select className={SELECT} value={access} onChange={event => setAccess(event.target.value as Access)} aria-label={t('صلاحية المفتاح', 'Key permission')}>
            {(Object.keys(ACCESS) as Access[]).map(option => <option key={option} value={option}>{t(ACCESS[option].ar, ACCESS[option].en)}</option>)}
          </select>
          <NeuroButton type="submit" tone="primary" disabled={busy !== null || !state || state.keys.length >= state.max_keys}>
            {busy === 'create' ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <KeyRound className="h-4 w-4" aria-hidden />}
            {t('أنشئ مفتاحاً', 'Create key')}
          </NeuroButton>
        </form>
        <p className="text-xs leading-6 text-mist">
          {t(
            'قراءة فقط: يرى سير العمل ونتائجها وطلبات الاعتماد. قراءة وتشغيل: يشغّل سير العمل أيضاً. تشغيل واعتماد: يعتمد أو يرفض التشغيل الذي ينتظر موافقتك، فأعطه فقط لمساعد يسألك قبل كل قرار.',
            'Read only: sees workflows, their results and approval requests. Read and run: also runs workflows. Run and approve: also approves or rejects runs waiting for you, so give it only to an assistant that asks you before every decision.',
          )}
        </p>

        {fresh && (
          <div role="status" className="flex flex-col gap-2 rounded-xl p-3 ring-1 ring-gold/40">
            <p className="text-sm font-semibold text-gold">{t('انسخ المفتاح الآن، فلن يظهر مرة أخرى:', 'Copy the key now; it will not be shown again:')}</p>
            <Field value={fresh} label={t('انسخ المفتاح', 'Copy key')} secret />
          </div>
        )}

        <span role="status" className={keyNote?.ok ? 'text-sm text-accent' : 'text-sm text-red-300'}>{keyNote?.text ?? ''}</span>

        {state && state.keys.length > 0 && (
          <ul className="flex flex-col gap-2" aria-label={t('مفاتيحك', 'Your keys')}>
            {state.keys.map(key => (
              <li key={key.id} className="flex items-center gap-3 rounded-xl px-3 py-2 shadow-well">
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate font-medium">{key.name}</span>
                  <span className="truncate text-xs text-mist">
                    <span dir="ltr">{key.prefix}…</span>
                    {' · '}
                    {t(ACCESS[key.access ?? 'run'].ar, ACCESS[key.access ?? 'run'].en)}
                    {' · '}
                    {key.last_used_at ? t(`آخر استخدام ${when(key.last_used_at, locale)}`, `Last used ${when(key.last_used_at, locale)}`) : t('لم يُستخدم بعد', 'Not used yet')}
                  </span>
                </span>
                <NeuroButton onClick={() => revoke(key)} disabled={busy !== null} className="shrink-0 px-3" aria-label={t(`ألغِ ${key.name}`, `Revoke ${key.name}`)}>
                  {busy === `revoke-${key.id}` ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Trash2 className="h-4 w-4" aria-hidden />}
                  <span className="hidden sm:inline">{t('ألغِ', 'Revoke')}</span>
                </NeuroButton>
              </li>
            ))}
          </ul>
        )}
        {state && <p className="text-xs text-mist">{t(`${state.keys.length} من ${state.max_keys} مفاتيح فعّالة.`, `${state.keys.length} of ${state.max_keys} active keys.`)}</p>}
      </Section>

      <Section
        icon={<Plug className="h-4 w-4 text-accent" aria-hidden />}
        title={t('٢. MCP: لمساعدات الذكاء الاصطناعي', '2. MCP: for AI assistants')}
        intro={t(
          'يضيف نجم إلى المساعد تسع أدوات: اسأل نجم، وسير العمل المحفوظ، وشغّل سير عمل، ونتائج التشغيل، وطلبات الاعتماد، واعتمد أو ارفض تشغيلاً، وابحث في الوكلاء، والحساب. الاعتماد والرفض يحتاجان مفتاحاً بصلاحية «تشغيل واعتماد». بعد إضافته من الكمبيوتر يظهر في تطبيق الجوال للحساب نفسه.',
          'Adds nine Najem tools to the assistant: ask Najem, saved workflows, run a workflow, run results, approval requests, approve or reject a run, find agents, and account. Approving and rejecting need a key with “Run and approve”. Once added on the computer it appears in the phone app of the same account.',
        )}
      >
        <div className="flex flex-col gap-1.5">
          <span className="text-sm font-semibold">{t('رابطك الشخصي (Claude وChatGPT وGrok)', 'Your personal address (Claude, ChatGPT and Grok)')}</span>
          {personalMcp ? (
            <Field value={personalMcp} label={t('انسخ رابط MCP', 'Copy MCP address')} secret />
          ) : (
            <p className="text-sm leading-7 text-mist">{t('أنشئ مفتاحاً أعلاه ليظهر رابطك هنا. الرابط يحتوي المفتاح، فلا تشاركه.', 'Create a key above and your address appears here. It contains the key, so do not share it.')}</p>
          )}
        </div>
        <div className="flex flex-col gap-1.5">
          <span className="text-sm font-semibold">{t('الرابط العام (المفتاح في ترويسة Authorization)', 'General address (key in the Authorization header)')}</span>
          <Field value={mcpUrl} label={t('انسخ الرابط العام', 'Copy general address')} />
        </div>
        <AssistantGuides mcpUrl={mcpUrl} apiBase={apiBase} shownKey={shownKey} />
      </Section>

      <Section
        icon={<Send className="h-4 w-4 text-accent" aria-hidden />}
        title={t('٣. API: لأي تطبيق أو أداة أتمتة', '3. API: for any app or automation tool')}
        intro={t(
          'واجهة REST بصيغة JSON لتطبيقات الجوال وZapier وMake وn8n وإجراءات GPT المخصصة. ملف OpenAPI يكفي لتعريف نجم في أي منصة تقبله.',
          'A JSON REST API for mobile apps, Zapier, Make, n8n and custom GPT actions. The OpenAPI file is enough to add Najem to any platform that accepts one.',
        )}
      >
        <Field value={apiBase} label={t('انسخ عنوان الواجهة', 'Copy API address')} />
        <Field value={`${apiBase}/openapi.json`} label={t('انسخ رابط OpenAPI', 'Copy OpenAPI address')} />
        <pre dir="ltr" className="relative overflow-x-auto rounded-xl bg-night/40 p-3 text-start text-xs leading-6 shadow-well"><code>{curl}</code></pre>
        <ul dir="ltr" className="flex flex-col gap-1 text-start text-xs text-mist">
          <li><code>POST /ask</code> · <code>GET /workflows</code> · <code>POST /workflows/{'{id}'}/run</code></li>
          <li><code>GET /workflows/{'{id}'}/runs</code> · <code>GET /agents?q=</code> · <code>GET /me</code></li>
        </ul>
        <p className="text-xs text-mist">{t('الحد: 60 طلباً في الدقيقة لكل مفتاح. التشغيل يُحسب من تشغيلات باقتك اليومية.', 'Limit: 60 requests a minute per key. Runs count toward your plan’s daily runs.')}</p>
      </Section>

      <Section
        icon={<Webhook className="h-4 w-4 text-accent" aria-hidden />}
        title={t('٤. Webhook: استقبل النتائج على رابطك', '4. Webhook: receive results at your address')}
        intro={t(
          'يرسل نجم نتيجة كل تشغيل لسير عملك إلى هذا الرابط (POST بصيغة JSON)، موقّعة بسرّك في الترويسة X-Najem-Signature. يقبل روابط https العامة فقط.',
          'Najem posts every run of your workflows to this address (POST, JSON), signed with your secret in the X-Najem-Signature header. Public https addresses only.',
        )}
      >
        <form onSubmit={saveHook} className="flex flex-col gap-2 sm:flex-row">
          <NeuroInput
            dir="ltr"
            type="url"
            inputMode="url"
            autoComplete="off"
            value={hookUrl}
            onChange={event => setHookUrl(event.target.value)}
            placeholder="https://hooks.example.com/najem"
            aria-label={t('رابط الاستقبال', 'Receiving address')}
            className="min-w-0 flex-1 text-start"
          />
          <NeuroButton type="submit" tone="primary" disabled={busy !== null || !state}>
            {busy === 'hook' ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Check className="h-4 w-4" aria-hidden />}
            {t('احفظ', 'Save')}
          </NeuroButton>
        </form>
        <div className="flex flex-wrap items-center gap-2">
          <NeuroButton onClick={testHook} disabled={busy !== null || !hookSaved}>
            {busy === 'test' ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Send className="h-4 w-4" aria-hidden />}
            {t('أرسل تجربة', 'Send a test')}
          </NeuroButton>
          {state?.webhook.has_secret && (
            <NeuroButton onClick={rotate} disabled={busy !== null}>
              {busy === 'rotate' ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <RefreshCw className="h-4 w-4" aria-hidden />}
              {t('سر توقيع جديد', 'New signing secret')}
            </NeuroButton>
          )}
          {hookSaved && <NeuroPill tone="success">{t('مفعّل', 'On')}</NeuroPill>}
        </div>
        {secret && (
          <div role="status" className="flex flex-col gap-2 rounded-xl p-3 ring-1 ring-gold/40">
            <p className="text-sm font-semibold text-gold">{t('سر التوقيع، يظهر مرة واحدة:', 'Signing secret, shown once:')}</p>
            <Field value={secret} label={t('انسخ السر', 'Copy secret')} secret />
            <p dir="ltr" className="text-start text-xs leading-6 text-mist">
              X-Najem-Signature = &quot;sha256=&quot; + HMAC_SHA256(secret, X-Najem-Timestamp + &quot;.&quot; + body)
            </p>
          </div>
        )}
        <span role="status" className={hookNote?.ok ? 'text-sm text-accent' : 'text-sm text-red-300'}>{hookNote?.text ?? ''}</span>
      </Section>
    </NeuroCard>
  );
}
