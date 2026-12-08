'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowUp,
  Check,
  Copy,
  Download,
  FileText,
  History,
  Loader2,
  Paperclip,
  Plus,
  Presentation,
  Search,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { Markdown } from '@/components/chat/Markdown';
import { parseSlides } from '@/lib/chat/slides';
import { cn } from '@/lib/utils';
import {
  ATTACHMENT_EXTENSIONS,
  ATTACHMENT_MAX_BYTES,
  ATTACHMENT_MAX_COUNT,
  CHAT_MODES,
  CHAT_MODE_AR,
  CHAT_MODE_HINT,
  DEPTHS,
  DEPTH_AR,
  DEPTH_HINT,
  type Attachment,
  type ChatMessage,
  type ChatMode,
  type ChatProvider,
  type ChatReply,
  type Conversation,
  type Depth,
} from '@/types/chat';

const STORAGE_KEY = 'najem-chats-v1';
const MAX_CONVERSATIONS = 30;

const MODE_ICON = { chat: Sparkles, slides: Presentation, documents: FileText, search: Search } as const;

const SUGGESTIONS: Record<ChatMode, string[]> = {
  chat: [
    'ما الفرق بين الفاتورة الضريبية والفاتورة الضريبية المبسطة في الإمارات؟',
    'اكتب رسالة متابعة مهذبة لعميل تأخر في سداد فاتورته',
    'كيف تُحسب مكافأة نهاية الخدمة لموظف أمضى أربع سنوات؟',
  ],
  slides: [
    'عرض لخطة التسويق للربع القادم لمطعم في دبي',
    'عرض تعريفي بشركة لإدارة الأملاك في أبوظبي',
    'عرض نتائج المبيعات السنوية لمجلس الإدارة',
  ],
  documents: [
    'مسودة عقد إيجار سكني في دبي لمدة سنة',
    'خطاب عرض وظيفي لمحاسب براتب شهري',
    'سياسة العمل عن بُعد للموظفين',
  ],
  search: [
    'ما شروط الدفع في عقود الموردين؟',
    'كم رصيد الإجازة السنوية حسب سياسة الموارد البشرية؟',
    'متى تنتهي الرخص والعقود التي يجب تجديدها؟',
  ],
};

const newId = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : String(Date.now()));

function loadConversations(): Conversation[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function NajemChat({ locale }: { locale: string }) {
  const router = useRouter();
  const params = useSearchParams();
  const modeParam = params.get('mode');
  const mode: ChatMode = (CHAT_MODES as readonly string[]).includes(modeParam ?? '') ? (modeParam as ChatMode) : 'chat';

  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [input, setInput] = useState('');
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [reading, setReading] = useState<string[]>([]);
  const [depth, setDepth] = useState<Depth>('medium');
  const [provider, setProvider] = useState<ChatProvider>('auto');
  const [providers, setProviders] = useState<{ id: string; label: string }[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [historyOpen, setHistoryOpen] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const active = conversations.find(c => c.id === activeId) ?? null;
  const messages = active?.messages ?? [];

  useEffect(() => {
    setConversations(loadConversations());
    fetch('/api/chat/providers')
      .then(r => (r.ok ? r.json() : null))
      .then(data => setProviders(Array.isArray(data?.available) ? data.available : []))
      .catch(() => setProviders([]));
  }, []);

  const persist = useCallback((next: Conversation[]) => {
    const trimmed = [...next].sort((a, b) => b.updated - a.updated).slice(0, MAX_CONVERSATIONS);
    setConversations(trimmed);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(trimmed));
    } catch {
      /* storage full: the conversation still works for this visit */
    }
  }, []);

  const startNew = useCallback(() => {
    abortRef.current?.abort();
    setActiveId(null);
    setAttachments([]);
    setInput('');
    setError('');
    setHistoryOpen(false);
    inputRef.current?.focus();
  }, []);

  // «محادثة جديدة» in the sidebar links to ?new=1.
  useEffect(() => {
    if (params.get('new') === '1') {
      startNew();
      router.replace(`/${locale}/chat${mode === 'chat' ? '' : `?mode=${mode}`}`);
    }
  }, [params, locale, mode, router, startNew]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end', behavior: 'smooth' });
  }, [messages.length, busy]);

  function setMode(next: ChatMode) {
    router.replace(`/${locale}/chat${next === 'chat' ? '' : `?mode=${next}`}`);
  }

  async function attach(files: FileList | null) {
    if (!files) return;
    setError('');
    for (const file of Array.from(files)) {
      const extension = file.name.split('.').pop()?.toLowerCase() ?? '';
      if (!ATTACHMENT_EXTENSIONS.includes(extension)) {
        setError(`«${file.name}»: الملفات المقبولة PDF وWord وExcel وPowerPoint والنصوص.`);
        continue;
      }
      if (file.size > ATTACHMENT_MAX_BYTES) {
        setError(`«${file.name}» أكبر من 20 ميغابايت.`);
        continue;
      }
      if (attachments.length + reading.length >= ATTACHMENT_MAX_COUNT) {
        setError('يمكن إرفاق خمسة ملفات في المحادثة.');
        break;
      }
      setReading(list => [...list, file.name]);
      try {
        const body = new FormData();
        body.set('file', file);
        const response = await fetch('/api/chat/extract', { method: 'POST', body });
        const data = await response.json().catch(() => null);
        if (!response.ok) throw new Error(typeof data?.error === 'string' ? data.error : 'تعذرت قراءة الملف.');
        setAttachments(list => [...list.filter(a => a.name !== data.name), data as Attachment]);
      } catch (failure) {
        setError(`«${file.name}»: ${failure instanceof Error ? failure.message : 'تعذرت قراءة الملف.'}`);
      } finally {
        setReading(list => list.filter(name => name !== file.name));
      }
    }
    if (fileRef.current) fileRef.current.value = '';
  }

  async function send(text = input) {
    const content = text.trim();
    if (!content || busy || reading.length) return;
    setError('');
    setBusy(true);

    const userMessage: ChatMessage = { role: 'user', content, files: attachments.map(a => a.name) };
    const base: Conversation = active ?? { id: newId(), title: content.slice(0, 48), mode, updated: Date.now(), messages: [] };
    const pending: Conversation = { ...base, mode, updated: Date.now(), messages: [...base.messages, userMessage] };
    const others = conversations.filter(c => c.id !== pending.id);
    persist([pending, ...others]);
    setActiveId(pending.id);
    setInput('');

    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const response = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          messages: pending.messages.map(m => ({ role: m.role, content: m.content })),
          attachments: attachments.map(a => ({ name: a.name, text: a.text })),
          depth,
          mode,
          provider,
        }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) throw new Error(typeof data?.error === 'string' ? data.error : 'تعذر الحصول على إجابة.');
      const { answer, ...meta } = data as ChatReply;
      persist([{ ...pending, updated: Date.now(), messages: [...pending.messages, { role: 'assistant', content: answer, meta }] }, ...others]);
    } catch (failure) {
      // Keep the question so it can be sent again.
      persist([{ ...pending, messages: base.messages }, ...others].filter(c => c.messages.length > 0));
      if (base.messages.length === 0) setActiveId(null);
      setInput(content);
      if (!(failure instanceof DOMException && failure.name === 'AbortError')) {
        setError(failure instanceof Error ? failure.message : 'تعذر الحصول على إجابة.');
      }
    } finally {
      abortRef.current = null;
      setBusy(false);
    }
  }

  function remove(id: string) {
    persist(conversations.filter(c => c.id !== id));
    if (id === activeId) startNew();
  }

  const ModeIcon = MODE_ICON[mode];

  const composer = (
    <form
      onSubmit={event => {
        event.preventDefault();
        void send();
      }}
      className="mx-auto flex w-full max-w-3xl flex-col gap-2"
    >
      {(attachments.length > 0 || reading.length > 0) && (
        <ul className="flex flex-wrap gap-2" aria-label="الملفات المرفقة">
          {attachments.map(a => (
            <li key={a.name} className="flex max-w-[16rem] items-center gap-2 rounded-[10px] bg-white/[0.05] py-1 pe-1 ps-3 text-xs text-ink/85">
              <FileText className="h-3.5 w-3.5 shrink-0 text-accent" aria-hidden />
              <span className="min-w-0 flex-1 truncate" dir="auto" title={a.truncated ? 'الملف طويل، أُخذ أوله فقط' : undefined}>{a.name}</span>
              <button type="button" onClick={() => setAttachments(list => list.filter(x => x.name !== a.name))} className="rounded-md p-1 text-mist hover:text-ink">
                <X className="h-3.5 w-3.5" aria-hidden />
                <span className="sr-only">إزالة {a.name}</span>
              </button>
            </li>
          ))}
          {reading.map(name => (
            <li key={name} className="flex max-w-[16rem] items-center gap-2 rounded-[10px] bg-white/[0.03] px-3 py-1.5 text-xs text-mist">
              <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" aria-hidden />
              <span className="min-w-0 flex-1 truncate" dir="auto">{name}</span>
            </li>
          ))}
        </ul>
      )}

      {error && <p role="alert" className="text-sm text-red-300">{error}</p>}


      {/* One card: the message on top, its controls in a row beneath. */}
      <div className="flex flex-col gap-2 rounded-[24px] bg-glass p-3 shadow-raised-sm transition-shadow focus-within:shadow-[0_0_0_1px_rgb(200_165_106/0.45)]">
        <input
          ref={fileRef}
          type="file"
          multiple
          hidden
          accept=".pdf,.docx,.xlsx,.pptx,.txt,.csv,.md"
          onChange={event => void attach(event.target.files)}
        />
        <label htmlFor="chat-input" className="sr-only">رسالتك</label>
        <textarea
          id="chat-input"
          ref={inputRef}
          rows={2}
          dir="auto"
          value={input}
          onChange={event => setInput(event.target.value)}
          onKeyDown={event => {
            if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              void send();
            }
          }}
          placeholder={CHAT_MODE_HINT[mode]}
          className="max-h-48 min-h-[3.25rem] w-full resize-none bg-transparent px-2 pt-1 text-base leading-7 text-ink placeholder:text-mist/70 focus:outline-none [field-sizing:content]"
        />

        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            disabled={busy}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-mist transition-colors hover:bg-white/[0.06] hover:text-ink disabled:opacity-45"
          >
            <Paperclip className="h-5 w-5" aria-hidden />
            <span className="sr-only">إرفاق ملف PDF أو Word أو Excel أو PowerPoint</span>
          </button>

          <fieldset className="flex items-center gap-2">
            <legend className="sr-only">درجة البحث</legend>
            <span className="hidden text-xs text-mist sm:inline" aria-hidden>درجة البحث</span>
            <div className="flex gap-1 rounded-full p-1 shadow-well">
              {DEPTHS.map(d => (
                <label key={d} title={DEPTH_HINT[d]} className={cn('cursor-pointer rounded-full px-2.5 py-1 text-xs transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-accent', depth === d ? 'bg-accent/15 text-accent' : 'text-mist hover:text-ink')}>
                  <input type="radio" name="depth" value={d} aria-label={`${DEPTH_AR[d]}: ${DEPTH_HINT[d]}`} checked={depth === d} onChange={() => setDepth(d)} className="sr-only" />
                  {DEPTH_AR[d]}
                </label>
              ))}
            </div>
          </fieldset>

          <label className="ms-auto flex min-w-0 items-center gap-2 text-xs text-mist">
            <span className="shrink-0">النموذج</span>
            {providers && providers.length === 0 ? (
              <span className="min-w-0 truncate text-ink/70">لم يُضبط بعد، والإجابة من ملفاتك</span>
            ) : (
              <select
                value={provider}
                onChange={event => setProvider(event.target.value as ChatProvider)}
                className="rounded-full bg-abyss px-3 py-1.5 text-xs text-ink shadow-well focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                <option value="auto">تلقائي</option>
                {(providers ?? []).map(p => <option key={p.id} value={p.id}>{p.label}</option>)}
              </select>
            )}
          </label>

          {busy ? (
            <button type="button" onClick={() => abortRef.current?.abort()} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/[0.08] text-ink hover:bg-white/[0.12]">
              <Square className="h-4 w-4" aria-hidden />
              <span className="sr-only">إيقاف</span>
            </button>
          ) : (
            <button type="submit" disabled={!input.trim() || reading.length > 0} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-accent text-night shadow-glow transition-colors hover:bg-accent-hover disabled:opacity-40 disabled:shadow-none">
              <ArrowUp className="h-5 w-5" aria-hidden />
              <span className="sr-only">إرسال</span>
            </button>
          )}
        </div>
      </div>
    </form>
  );

  return (
    <div className="mx-auto flex h-[calc(100dvh-4.25rem)] w-[min(78rem,calc(100%-1.5rem))] gap-4 py-3 lg:h-dvh">
      <section className="flex min-w-0 flex-1 flex-col overflow-hidden rounded-panel bg-night/60 shadow-raised">
        {/* Modes */}
        <header className="flex items-center gap-2 border-b border-white/[0.06] p-2">
          <div role="tablist" aria-label="نوع العمل" className="relative flex min-w-0 flex-1 gap-1 overflow-x-auto [scrollbar-width:none]">
            {CHAT_MODES.map(m => {
              const Icon = MODE_ICON[m];
              return (
                <button
                  key={m}
                  type="button"
                  role="tab"
                  aria-selected={mode === m}
                  onClick={() => setMode(m)}
                  className={cn(
                    'flex shrink-0 items-center gap-2 rounded-[12px] px-3 py-2 text-sm transition-colors',
                    mode === m ? 'bg-white/[0.08] text-ink' : 'text-mist hover:text-ink',
                  )}
                >
                  <Icon className={cn('h-4 w-4', m === 'chat' && 'text-accent')} aria-hidden />
                  {CHAT_MODE_AR[m]}
                </button>
              );
            })}
          </div>
          <button type="button" onClick={() => setHistoryOpen(o => !o)} aria-expanded={historyOpen} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] text-mist hover:text-ink lg:hidden">
            <History className="h-[18px] w-[18px]" aria-hidden />
            <span className="sr-only">المحادثات السابقة</span>
          </button>
          <button type="button" onClick={startNew} className="flex shrink-0 items-center gap-1.5 rounded-[10px] px-3 py-2 text-sm text-mist hover:text-ink">
            <Plus className="h-4 w-4" aria-hidden />
            <span className="hidden sm:inline">محادثة جديدة</span>
          </button>
        </header>

        {/* Conversation */}
        <div className="relative min-h-0 flex-1 overflow-y-auto px-4 py-6 sm:px-8" aria-live="polite">
          {messages.length === 0 ? (
            <div className="mx-auto flex min-h-full w-full max-w-3xl flex-col items-center justify-center gap-6 text-center">
              <span className="flex h-14 w-14 items-center justify-center rounded-full text-accent shadow-glow">
                <ModeIcon className="h-6 w-6" aria-hidden />
              </span>
              <div>
                <h1 className="text-2xl font-semibold">{mode === 'chat' ? 'كيف أساعدك اليوم؟' : CHAT_MODE_AR[mode]}</h1>
                <p className="mt-2 text-sm leading-7 text-mist">{CHAT_MODE_HINT[mode]}</p>
              </div>
              <div className="w-full text-start">{composer}</div>
              <ul className="flex w-full max-w-xl flex-col gap-2">
                {SUGGESTIONS[mode].map(s => (
                  <li key={s}>
                    <button type="button" onClick={() => send(s)} disabled={busy} className="w-full rounded-[14px] bg-glass px-4 py-3 text-start text-sm text-ink/85 shadow-raised-sm transition-colors hover:bg-white/[0.07] hover:text-ink">
                      {s}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <ol className="mx-auto flex max-w-3xl flex-col gap-6">
              {messages.map((m, i) => (
                <li key={i} className={cn('flex flex-col gap-2', m.role === 'user' ? 'items-start' : 'items-stretch')}>
                  {m.role === 'user' ? <UserBubble message={m} /> : <AssistantAnswer message={m} mode={active?.mode ?? mode} />}
                </li>
              ))}
              {busy && (
                <li className="flex items-center gap-3 text-sm text-mist">
                  <Loader2 className="h-4 w-4 animate-spin text-accent" aria-hidden />
                  {depth === 'max' ? 'نجم يفكر بعمق، قد يستغرق ذلك دقيقة أو أكثر…' : 'نجم يكتب الإجابة…'}
                </li>
              )}
            </ol>
          )}
          <div ref={endRef} />
        </div>

        {/* With a conversation open the composer rests at the bottom; before that it sits mid-screen. */}
        {messages.length > 0 && <div className="px-3 pb-3 pt-1 sm:px-8">{composer}</div>}
      </section>

      {/* History */}
      <aside
        className={cn(
          'w-64 shrink-0 flex-col overflow-hidden rounded-panel bg-night/60 shadow-raised',
          historyOpen ? 'fixed inset-x-3 bottom-3 top-16 z-30 flex w-auto lg:static lg:w-64' : 'hidden lg:flex',
        )}
        aria-label="المحادثات السابقة"
      >
        <div className="flex items-center justify-between gap-2 px-4 pb-2 pt-4">
          <h2 className="text-sm font-semibold">المحادثات</h2>
          <button type="button" onClick={() => setHistoryOpen(false)} className="rounded-md p-1 text-mist hover:text-ink lg:hidden">
            <X className="h-4 w-4" aria-hidden />
            <span className="sr-only">إغلاق</span>
          </button>
        </div>
        <div className="relative min-h-0 flex-1 overflow-y-auto px-2 pb-3">
          {conversations.length === 0 ? (
            <p className="px-2 py-3 text-xs leading-6 text-mist">تُحفظ محادثاتك في هذا المتصفح فقط.</p>
          ) : (
            <ul className="flex flex-col gap-0.5">
              {conversations.map(c => {
                const Icon = MODE_ICON[c.mode] ?? Sparkles;
                return (
                  <li key={c.id} className="group flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        setActiveId(c.id);
                        setHistoryOpen(false);
                        if (c.mode !== mode) setMode(c.mode);
                      }}
                      aria-current={c.id === activeId ? 'true' : undefined}
                      className={cn('flex min-w-0 flex-1 items-center gap-2 rounded-[10px] px-2 py-2 text-start text-sm', c.id === activeId ? 'bg-white/[0.07] text-ink' : 'text-mist hover:text-ink')}
                    >
                      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden />
                      <span className="min-w-0 flex-1 truncate" dir="auto">{c.title}</span>
                    </button>
                    <button type="button" onClick={() => remove(c.id)} className="shrink-0 rounded-md p-1.5 text-mist opacity-0 hover:text-red-300 focus:opacity-100 group-hover:opacity-100">
                      <Trash2 className="h-3.5 w-3.5" aria-hidden />
                      <span className="sr-only">حذف «{c.title}»</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </aside>
    </div>
  );
}

function UserBubble({ message }: { message: ChatMessage }) {
  return (
    <>
      <div className="max-w-[85%] whitespace-pre-wrap rounded-[18px] rounded-ss-[6px] bg-brand-royal/70 px-4 py-3 text-[0.95rem] leading-7 text-ink shadow-raised-sm" dir="auto">
        {message.content}
      </div>
      {message.files && message.files.length > 0 && (
        <p className="flex flex-wrap gap-1.5 text-xs text-mist">
          {message.files.map(name => (
            <span key={name} className="inline-flex items-center gap-1 rounded-md bg-white/[0.04] px-2 py-0.5" dir="auto">
              <FileText className="h-3 w-3" aria-hidden />
              {name}
            </span>
          ))}
        </p>
      )}
    </>
  );
}

function AssistantAnswer({ message, mode }: { message: ChatMessage; mode: ChatMode }) {
  const [copied, setCopied] = useState(false);
  const meta = message.meta;
  const slides = mode === 'slides' ? parseSlides(message.content) : [];

  function download() {
    const blob = new Blob([message.content], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = mode === 'slides' ? 'najem-slides.md' : 'najem-document.md';
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <article className="flex flex-col gap-3">
      {slides.length > 0 ? (
        <ol className="grid gap-3 sm:grid-cols-2">
          {slides.map((slide, i) => (
            <li key={i} className="flex aspect-[16/10] flex-col gap-2 overflow-hidden rounded-[16px] bg-glass p-4 shadow-raised-sm">
              <div className="flex items-baseline gap-2">
                <span className="shrink-0 text-xs tabular-nums text-accent">{i + 1}</span>
                <h3 className="min-w-0 flex-1 text-sm font-semibold leading-6" dir="auto">{slide.title}</h3>
              </div>
              <ul className="min-h-0 flex-1 list-disc space-y-1 overflow-hidden ps-5 text-xs leading-6 text-ink/85 marker:text-mist" dir="auto">
                {slide.points.map((p, j) => <li key={j}>{p.replace(/\*\*/g, '')}</li>)}
              </ul>
              {slide.notes && <p className="line-clamp-2 border-t border-white/[0.06] pt-2 text-[0.7rem] leading-5 text-mist" dir="auto">{slide.notes}</p>}
            </li>
          ))}
        </ol>
      ) : (
        <Markdown text={message.content} />
      )}

      <div className="flex flex-wrap items-center gap-1.5 text-xs text-mist">
        {meta && (
          <>
            <span className="rounded-md bg-white/[0.04] px-2 py-0.5">{meta.provider_label}</span>
            <span className="rounded-md bg-white/[0.04] px-2 py-0.5">درجة البحث: {DEPTH_AR[meta.depth]}</span>
            {meta.masked && (
              <span className="inline-flex items-center gap-1 rounded-md bg-emerald-400/10 px-2 py-0.5 text-emerald-300">
                <ShieldCheck className="h-3 w-3" aria-hidden />
                أُخفيت بيانات شخصية
              </span>
            )}
            {meta.legal_context && <span className="rounded-md bg-gold/10 px-2 py-0.5 text-gold">سؤال قانوني: بقي على خادم نجم</span>}
          </>
        )}
        <span className="flex-1" />
        <button
          type="button"
          onClick={() => {
            void navigator.clipboard.writeText(message.content).then(() => {
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            });
          }}
          className="inline-flex items-center gap-1 rounded-md px-2 py-1 hover:text-ink"
        >
          {copied ? <Check className="h-3.5 w-3.5" aria-hidden /> : <Copy className="h-3.5 w-3.5" aria-hidden />}
          {copied ? 'نُسخ' : 'نسخ'}
        </button>
        {(mode === 'slides' || mode === 'documents') && (
          <button type="button" onClick={download} className="inline-flex items-center gap-1 rounded-md px-2 py-1 hover:text-ink">
            <Download className="h-3.5 w-3.5" aria-hidden />
            تنزيل
          </button>
        )}
      </div>

      {meta && meta.agents.length > 0 && (
        <p className="flex flex-wrap items-center gap-1.5 text-xs text-mist">
          <span>الوكلاء:</span>
          {meta.agents.map(a => <span key={a.id} className="rounded-md bg-accent/10 px-2 py-0.5 text-accent">{a.name}</span>)}
        </p>
      )}

      {meta && meta.sources.length > 0 && (
        <details className="rounded-[12px] bg-white/[0.03] px-3 py-2 text-xs text-mist">
          <summary className="cursor-pointer select-none">المصادر ({meta.sources.length})</summary>
          <ol className="mt-2 flex flex-col gap-2">
            {meta.sources.map((s, i) => (
              <li key={i} className="leading-6">
                <span className="text-accent">[{i + 1}]</span> <span className="text-ink/85" dir="auto">{s.name}</span>
                <p className="line-clamp-3 whitespace-pre-line" dir="auto">{s.excerpt}</p>
              </li>
            ))}
          </ol>
        </details>
      )}
    </article>
  );
}
