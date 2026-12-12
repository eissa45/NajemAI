'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowUp,
  Check,
  Copy,
  FileText,
  History,
  Loader2,
  Lock,
  Paperclip,
  Presentation,
  Search,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { DepthPicker } from '@/components/chat/DepthPicker';
import { DeckView, DesignGallery, DesignSelect, DocumentView, ExportButtons } from '@/components/chat/Designs';
import { Markdown } from '@/components/chat/Markdown';
import { parseSlides } from '@/lib/chat/slides';
import { cn } from '@/lib/utils';
import { useLocale, useT } from '@/lib/useT';
import {
  ATTACHMENT_EXTENSIONS,
  ATTACHMENT_MAX_BYTES,
  ATTACHMENT_MAX_COUNT,
  CHAT_MODES,
  chatModeHint,
  chatModeLabel,
  depthLabel,
  type Attachment,
  type ChatMessage,
  type ChatMode,
  type ChatReply,
  type Conversation,
  type ChatAssistant,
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

// Suggestions on /en: the bot answers in the language it is asked in.
const SUGGESTIONS_EN: Record<ChatMode, string[]> = {
  chat: [
    'What is the difference between a tax invoice and a simplified tax invoice in the UAE?',
    'Write a polite follow-up to a client who is late paying an invoice',
    'How is end-of-service gratuity calculated for an employee with four years of service?',
  ],
  slides: [
    'A marketing plan for next quarter for a restaurant in Dubai',
    'A company profile for a property management firm in Abu Dhabi',
    'Annual sales results for the board of directors',
  ],
  documents: [
    'A one-year residential lease draft in Dubai',
    'A job offer letter for an accountant on a monthly salary',
    'A remote work policy for employees',
  ],
  search: [
    'What are the payment terms in our supplier contracts?',
    'How much annual leave does the HR policy allow?',
    'Which licences and contracts are due for renewal, and when?',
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
  const t = useT();
  const suggestions = locale === 'en' ? SUGGESTIONS_EN : SUGGESTIONS;
  const modeParam = params.get('mode');
  const mode: ChatMode = (CHAT_MODES as readonly string[]).includes(modeParam ?? '') ? (modeParam as ChatMode) : 'chat';

  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [input, setInput] = useState('');
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [reading, setReading] = useState<string[]>([]);
  const [depth, setDepth] = useState<Depth>('medium');
  // «حساس»: this question stays on Najem's server and never reaches a cloud model.
  const [sensitive, setSensitive] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [historyOpen, setHistoryOpen] = useState(false);
  // A conversation started from «محادثة جديدة» asks every model; one from «نجم بوت» reads the official sources.
  const [freshAssistant, setFreshAssistant] = useState<ChatAssistant>('gov');
  const abortRef = useRef<AbortController | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const active = conversations.find(c => c.id === activeId) ?? null;
  const messages = active?.messages ?? [];
  const assistant: ChatAssistant = active ? (active.assistant ?? 'gov') : freshAssistant;

  useEffect(() => {
    setConversations(loadConversations());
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

  // «محادثة جديدة» in the sidebar links to ?new=1 (every model), «نجم بوت» to ?bot=1 (official sources).
  useEffect(() => {
    if (params.get('new') === '1' || params.get('bot') === '1') {
      setFreshAssistant(params.get('new') === '1' ? 'all' : 'gov');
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
        setError(t(
          `«${file.name}»: الملفات المقبولة PDF وWord وExcel وPowerPoint والنصوص.`,
          `"${file.name}": accepted files are PDF, Word, Excel, PowerPoint and text.`,
        ));
        continue;
      }
      if (file.size > ATTACHMENT_MAX_BYTES) {
        setError(t(`«${file.name}» أكبر من 20 ميغابايت.`, `"${file.name}" is larger than 20 MB.`));
        continue;
      }
      if (attachments.length + reading.length >= ATTACHMENT_MAX_COUNT) {
        setError(t('يمكن إرفاق خمسة ملفات في المحادثة.', 'You can attach up to five files to a conversation.'));
        break;
      }
      setReading(list => [...list, file.name]);
      try {
        const body = new FormData();
        body.set('file', file);
        const response = await fetch('/api/chat/extract', { method: 'POST', body });
        const data = await response.json().catch(() => null);
        if (!response.ok) throw new Error(typeof data?.error === 'string' ? data.error : t('تعذرت قراءة الملف.', 'The file could not be read.'));
        setAttachments(list => [...list.filter(a => a.name !== data.name), data as Attachment]);
      } catch (failure) {
        const reason = failure instanceof Error ? failure.message : t('تعذرت قراءة الملف.', 'The file could not be read.');
        setError(t(`«${file.name}»: ${reason}`, `"${file.name}": ${reason}`));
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
    const base: Conversation = active ?? { id: newId(), title: content.slice(0, 48), mode, assistant, updated: Date.now(), messages: [] };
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
          provider: 'auto',
          assistant,
          private: sensitive,
        }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) throw new Error(typeof data?.error === 'string' ? data.error : t('تعذر الحصول على إجابة.', 'Could not get an answer.'));
      const { answer, ...meta } = data as ChatReply;
      persist([{ ...pending, updated: Date.now(), messages: [...pending.messages, { role: 'assistant', content: answer, meta }] }, ...others]);
    } catch (failure) {
      // Keep the question so it can be sent again.
      persist([{ ...pending, messages: base.messages }, ...others].filter(c => c.messages.length > 0));
      if (base.messages.length === 0) setActiveId(null);
      setInput(content);
      if (!(failure instanceof DOMException && failure.name === 'AbortError')) {
        setError(failure instanceof Error ? failure.message : t('تعذر الحصول على إجابة.', 'Could not get an answer.'));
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
        <ul className="flex flex-wrap gap-2" aria-label={t('الملفات المرفقة', 'Attached files')}>
          {attachments.map(a => (
            <li key={a.name} className="flex max-w-[16rem] items-center gap-2 rounded-[10px] bg-tint/[0.05] py-1 pe-1 ps-3 text-xs text-ink/85">
              <FileText className="h-3.5 w-3.5 shrink-0 text-accent" aria-hidden />
              <span className="min-w-0 flex-1 truncate" dir="auto" title={a.truncated ? t('الملف طويل، أُخذ أوله فقط', 'Long file: only the first part was used') : undefined}>{a.name}</span>
              <button type="button" onClick={() => setAttachments(list => list.filter(x => x.name !== a.name))} className="rounded-md p-1 text-mist hover:text-ink">
                <X className="h-3.5 w-3.5" aria-hidden />
                <span className="sr-only">{t(`إزالة ${a.name}`, `Remove ${a.name}`)}</span>
              </button>
            </li>
          ))}
          {reading.map(name => (
            <li key={name} className="flex max-w-[16rem] items-center gap-2 rounded-[10px] bg-tint/[0.03] px-3 py-1.5 text-xs text-mist">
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
        <label htmlFor="chat-input" className="sr-only">{t('رسالتك', 'Your message')}</label>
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
          placeholder={chatModeHint(mode, locale)}
          className="max-h-48 min-h-[3.25rem] w-full resize-none bg-transparent px-2 pt-1 text-base leading-7 text-ink placeholder:text-mist/70 focus:outline-none [field-sizing:content]"
        />

        <div className="relative flex flex-wrap items-center gap-x-3 gap-y-2">
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            disabled={busy}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-mist transition-colors hover:bg-tint/[0.06] hover:text-ink disabled:opacity-45"
          >
            <Paperclip className="h-5 w-5" aria-hidden />
            <span className="sr-only">{t('إرفاق ملف PDF أو Word أو Excel أو PowerPoint', 'Attach a PDF, Word, Excel or PowerPoint file')}</span>
          </button>

          <button
            type="button"
            onClick={() => setSensitive(value => !value)}
            aria-pressed={sensitive}
            title={t(
              'حساس: لا يُرسل السؤال إلى أي نموذج سحابي. تأتي الإجابة من ملفاتك فقط.',
              "Sensitive: the question is not sent to any cloud model. The answer comes from your files only.",
            )}
            className={cn(
              'flex h-10 min-w-10 shrink-0 items-center justify-center gap-1.5 rounded-full px-2.5 text-sm sm:px-3 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-accent',
              sensitive ? 'bg-emerald-400/15 text-emerald-300' : 'text-mist hover:bg-tint/[0.06] hover:text-ink',
            )}
          >
            <Lock className="h-4 w-4" aria-hidden />
            <span className="max-sm:sr-only">{t('حساس', 'Sensitive')}</span>
          </button>

          <DepthPicker depth={depth} onDepth={setDepth} />

          {busy ? (
            <button type="button" onClick={() => abortRef.current?.abort()} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-tint/[0.08] text-ink hover:bg-tint/[0.12]">
              <Square className="h-4 w-4" aria-hidden />
              <span className="sr-only">{t('إيقاف', 'Stop')}</span>
            </button>
          ) : (
            <button type="submit" disabled={!input.trim() || reading.length > 0} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-accent text-night shadow-glow transition-colors hover:bg-accent-hover disabled:opacity-40 disabled:shadow-none">
              <ArrowUp className="h-5 w-5" aria-hidden />
              <span className="sr-only">{t('إرسال', 'Send')}</span>
            </button>
          )}
        </div>
      </div>
    </form>
  );

  return (
    <div className="mx-auto flex h-[calc(100dvh-4.25rem)] w-[min(78rem,calc(100%-1.5rem))] gap-4 py-3 lg:h-dvh">
      <section className="relative flex min-w-0 flex-1 flex-col overflow-hidden rounded-panel bg-night/60 shadow-raised">
        {/* Modes and «new chat» live in the sidebar; phones keep one button for earlier conversations. */}
        <button type="button" onClick={() => setHistoryOpen(o => !o)} aria-expanded={historyOpen} className="absolute end-2 top-2 z-10 flex h-9 w-9 items-center justify-center rounded-[10px] bg-night/70 text-mist hover:text-ink lg:hidden">
          <History className="h-[18px] w-[18px]" aria-hidden />
          <span className="sr-only">{t('المحادثات السابقة', 'Previous conversations')}</span>
        </button>

        {/* Conversation */}
        <div className="relative min-h-0 flex-1 overflow-y-auto px-4 py-6 sm:px-8" aria-live="polite">
          {messages.length === 0 ? (
            <div className="mx-auto flex min-h-full w-full max-w-3xl flex-col items-center justify-center gap-6 text-center">
              <span className="flex h-14 w-14 items-center justify-center rounded-full text-accent shadow-glow">
                <ModeIcon className="h-6 w-6" aria-hidden />
              </span>
              <div>
                <h1 className="text-2xl font-semibold">
                  {mode !== 'chat'
                    ? chatModeLabel(mode, locale)
                    : assistant === 'gov'
                      ? t('نجم بوت: المصادر الحكومية الرسمية', 'Najem Bot: official UAE sources')
                      : t('محادثة جديدة بجميع النماذج', 'New chat with every model')}
                </h1>
                <p className="mx-auto mt-2 max-w-xl text-sm leading-7 text-mist">
                  {mode !== 'chat'
                    ? chatModeHint(mode, locale)
                    : assistant === 'gov'
                      ? t('اسأل عن القوانين والإجراءات والرسوم والخدمات في دولة الإمارات. يقرأ نجم بوت مواقع الجهات الاتحادية والمحلية الرسمية، ويذكر الجهة والرابط مع كل معلومة.', 'Ask about UAE laws, procedures, fees and services. Najem Bot reads the official federal and local government sites and cites the entity and link for each point.')
                      : t('تكتب النماذج المتاحة إجاباتها، ثم تُقارن وتُدمج في إجابة واحدة هي الأدق.', 'The available models each write an answer; they are compared and merged into the single most accurate one.')}
                </p>
              </div>
              <div className="w-full text-start">{composer}</div>
              <ul aria-label={t('اقتراحات للبدء', 'Suggestions to get started')} className="-mt-2 flex w-full flex-wrap justify-center gap-2">
                {suggestions[mode].map(s => (
                  <li key={s}>
                    <button type="button" onClick={() => send(s)} disabled={busy} className="rounded-full bg-glass px-3.5 py-1.5 text-start text-[13px] text-ink/80 shadow-raised-sm transition-colors hover:bg-tint/[0.07] hover:text-ink">
                      {s}
                    </button>
                  </li>
                ))}
              </ul>
              {(mode === 'slides' || mode === 'documents') && <DesignGallery kind={mode} />}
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
                  {depth === 'max'
                    ? t('نجم يفكر بعمق، قد يستغرق ذلك دقيقة أو أكثر…', 'Najem is thinking deeply. This may take a minute or more…')
                    : t('نجم يكتب الإجابة…', 'Najem is writing the answer…')}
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
        aria-label={t('المحادثات السابقة', 'Previous conversations')}
      >
        <div className="flex items-center justify-between gap-2 px-4 pb-2 pt-4">
          <h2 className="text-sm font-semibold">{t('المحادثات', 'Conversations')}</h2>
          <button type="button" onClick={() => setHistoryOpen(false)} className="rounded-md p-1 text-mist hover:text-ink lg:hidden">
            <X className="h-4 w-4" aria-hidden />
            <span className="sr-only">{t('إغلاق', 'Close')}</span>
          </button>
        </div>
        <div className="relative min-h-0 flex-1 overflow-y-auto px-2 pb-3">
          {conversations.length === 0 ? (
            <p className="px-2 py-3 text-xs leading-6 text-mist">{t('تُحفظ محادثاتك في هذا المتصفح فقط.', 'Your conversations are saved in this browser only.')}</p>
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
                      className={cn('flex min-w-0 flex-1 items-center gap-2 rounded-[10px] px-2 py-2 text-start text-sm', c.id === activeId ? 'bg-tint/[0.07] text-ink' : 'text-mist hover:text-ink')}
                    >
                      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden />
                      <span className="min-w-0 flex-1 truncate" dir="auto">{c.title}</span>
                    </button>
                    <button type="button" onClick={() => remove(c.id)} className="shrink-0 rounded-md p-1.5 text-mist opacity-0 hover:text-red-300 focus:opacity-100 group-hover:opacity-100">
                      <Trash2 className="h-3.5 w-3.5" aria-hidden />
                      <span className="sr-only">{t(`حذف «${c.title}»`, `Delete "${c.title}"`)}</span>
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
            <span key={name} className="inline-flex items-center gap-1 rounded-md bg-tint/[0.04] px-2 py-0.5" dir="auto">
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
  const locale = useLocale();
  const t = useT();
  const meta = message.meta;
  const slides = mode === 'slides' ? parseSlides(message.content) : [];

  const designed = slides.length > 0 ? 'slides' : mode === 'documents' ? 'documents' : null;

  return (
    <article className="flex flex-col gap-3">
      {slides.length > 0 ? (
        <DeckView slides={slides} />
      ) : mode === 'documents' ? (
        <DocumentView content={message.content} />
      ) : (
        <Markdown text={message.content} />
      )}

      <div className="flex flex-wrap items-center gap-1.5 text-xs text-mist">
        {meta && (
          <>
            <span className="rounded-md bg-tint/[0.04] px-2 py-0.5">{t('درجة البحث:', 'Search level:')} {depthLabel(meta.depth, locale)}</span>
            {meta.masked && (
              <span className="inline-flex items-center gap-1 rounded-md bg-emerald-400/10 px-2 py-0.5 text-emerald-300">
                <ShieldCheck className="h-3 w-3" aria-hidden />
                {t('أُخفيت بيانات شخصية', 'Personal data hidden')}
              </span>
            )}
            {meta.private && (
              <span className="inline-flex items-center gap-1 rounded-md bg-emerald-400/10 px-2 py-0.5 text-emerald-300">
                <Lock className="h-3 w-3" aria-hidden />
                {t('حساس: بقي على خادم نجم', "Sensitive: kept on Najem's server")}
              </span>
            )}
            {meta.legal_context && <span className="rounded-md bg-gold/10 px-2 py-0.5 text-gold">{t('سؤال قانوني: من ذاكرة المنشأة', 'Legal question: from organisation memory')}</span>}
            {meta.models && meta.models.length > 1 && (
              <span className="rounded-md bg-accent/10 px-2 py-0.5 text-accent">{t(`دُمجت من ${meta.models.length} نماذج: ${meta.models.join('، ')}`, `Merged from ${meta.models.length} models: ${meta.models.join(', ')}`)}</span>
            )}
            {meta.sources.some(s => s.url) && (
              <span className="rounded-md bg-emerald-500/10 px-2 py-0.5 text-emerald-600 dark:text-emerald-400">{t('من مصادر حكومية رسمية', 'From official government sources')}</span>
            )}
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
          {copied ? t('نُسخ', 'Copied') : t('نسخ', 'Copy')}
        </button>
        {designed && (
          <>
            <DesignSelect kind={designed} />
            <ExportButtons kind={designed} content={message.content} />
          </>
        )}
      </div>

      {meta && meta.agents.length > 0 && (
        <p className="flex flex-wrap items-center gap-1.5 text-xs text-mist">
          <span>{t('الوكلاء:', 'Agents:')}</span>
          {meta.agents.map(a => <span key={a.id} className="rounded-md bg-accent/10 px-2 py-0.5 text-accent">{a.name}</span>)}
        </p>
      )}

      {meta?.tools && meta.tools.length > 0 && (
        <p className="flex flex-wrap items-center gap-1.5 text-xs text-mist">
          <span>{t('أدوات نجم:', 'Najem tools:')}</span>
          {meta.tools.map((tool, i) => (
            <span key={i} className={tool.ok ? 'rounded-md bg-emerald-500/10 px-2 py-0.5 text-emerald-600 dark:text-emerald-400' : 'rounded-md bg-tint/[0.04] px-2 py-0.5 line-through'}>
              {t(tool.label_ar, tool.label_en)}
            </span>
          ))}
        </p>
      )}

      {meta && meta.sources.length > 0 && (
        <details className="rounded-[12px] bg-tint/[0.03] px-3 py-2 text-xs text-mist">
          <summary className="cursor-pointer select-none">{t('المصادر', 'Sources')} ({meta.sources.length})</summary>
          <ol className="mt-2 flex flex-col gap-2">
            {meta.sources.map((s, i) => (
              <li key={i} className="leading-6">
                <span className="text-accent">[{i + 1}]</span>{' '}
                {s.url && /^https:\/\//.test(s.url) ? (
                  <a href={s.url} target="_blank" rel="noopener noreferrer" className="text-accent underline underline-offset-2 hover:no-underline" dir="auto">{s.name}</a>
                ) : (
                  <span className="text-ink/85" dir="auto">{s.name}</span>
                )}
                <p className="line-clamp-3 whitespace-pre-line" dir="auto">{s.excerpt}</p>
              </li>
            ))}
          </ol>
        </details>
      )}
    </article>
  );
}
