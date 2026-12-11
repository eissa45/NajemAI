'use client';

import { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useT } from '@/lib/useT';

type Props = {
  /** The general MCP address; the key goes in the Authorization header. */
  mcpUrl: string;
  /** The REST API base; its OpenAPI file is at `${apiBase}/openapi.json`. */
  apiBase: string;
  /** The key just created, or a placeholder. */
  shownKey: string;
};

type Guide = { id: string; name: string; steps: string[]; message?: string; code?: string };

/**
 * «اختر مساعدك»: how to add Najem to each AI assistant, with a ready snippet. Every assistant here
 * uses one of the two doors Najem already has: the MCP server or the REST API (OpenAPI).
 */
export function AssistantGuides({ mcpUrl, apiBase, shownKey }: Props) {
  const t = useT();
  const [chosen, setChosen] = useState('claude');
  const [copied, setCopied] = useState(false);
  const copyMessage = (text: string) =>
    navigator.clipboard?.writeText(text).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }).catch(() => undefined);
  const openApi = `${apiBase}/openapi.json`;

  const guides: Guide[] = [
    {
      id: 'claude',
      name: 'Claude',
      steps: [
        t('من claude.ai افتح الإعدادات ← الموصلات (Connectors) ← أضف موصلاً مخصصاً.', 'On claude.ai open Settings → Connectors → Add custom connector.'),
        t('الصق رابطك الشخصي، ثم فعّل الموصل في المحادثة. يظهر بعدها في تطبيق Claude على الجوال.', 'Paste your personal address, then turn the connector on in a chat. It then appears in the Claude phone app.'),
      ],
    },
    {
      id: 'chatgpt',
      name: 'ChatGPT',
      steps: [
        t('الإعدادات ← التطبيقات والموصلات ← وضع المطوّر، ثم أنشئ موصلاً.', 'Settings → Apps & Connectors → Developer mode, then create a connector.'),
        t('الصق رابطك الشخصي واختر «بدون مصادقة»، فالمفتاح داخل الرابط.', 'Paste your personal address and choose “No authentication”: the key is in the address.'),
        t('أو أنشئ GPT مخصصاً وأضف إجراءً (Action) من ملف OpenAPI بمصادقة Bearer.', 'Or build a custom GPT and add an Action from the OpenAPI file with Bearer authentication.'),
      ],
      code: openApi,
    },
    {
      id: 'gemini',
      name: 'Gemini',
      steps: [
        t('Gemini CLI: أضف نجم إلى mcpServers في ملف `~/.gemini/settings.json` كما يلي.', 'Gemini CLI: add Najem to mcpServers in `~/.gemini/settings.json` as below.'),
      ],
      code: JSON.stringify({ mcpServers: { najem: { httpUrl: mcpUrl, headers: { Authorization: `Bearer ${shownKey}` } } } }, null, 2),
    },
    {
      id: 'grok',
      name: 'Grok',
      steps: [
        t('تطبيق Grok: افتح الموصلات (Connectors) وأضف موصلاً مخصصاً برابط MCP، والصق رابطك الشخصي.', 'Grok app: open Connectors, add a custom connector by MCP address, and paste your personal address.'),
        t('واجهة xAI البرمجية وبوتات Grok: أضف نجم أداةً من نوع mcp في الطلب، كما في المثال.', 'xAI API and Grok bots: add Najem as an mcp tool in the request, as in the example.'),
      ],
      code: `curl https://api.x.ai/v1/responses \\
  -H "Authorization: Bearer $XAI_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
  "model": "grok-4.7",
  "input": "Ask Najem: what is the UAE VAT rate?",
  "tools": [{
    "type": "mcp",
    "server_label": "najem",
    "server_url": "${mcpUrl}",
    "authorization": "${shownKey}"
  }]
}'`,
    },
    {
      id: 'muse',
      name: 'Muse',
      steps: [
        t('تطبيق Muse من Meta لا يقبل رابط MCP مباشرة، بل يبني «موصلاً مخصصاً» بنفسه. أرسل له الرسالة التالية، والصق مفتاحك حين يطلبه ليحفظه في مخزن بياناته الآمن.', 'The Muse app from Meta does not take an MCP address; it builds a “custom connector” itself. Send it the message below, and paste your key when it asks, so it keeps it in its secure credential store.'),
        t('Muse Code (للمطورين): أضف نجم إلى mcp_servers في ملف `~/.config/muse/settings.json`، وضع المفتاح في المتغير `NAJEM_KEY`.', 'Muse Code (for developers): add Najem to mcp_servers in `~/.config/muse/settings.json`, with the key in the `NAJEM_KEY` variable.'),
      ],
      message: t(
        `أنشئ موصلاً مخصصاً لخدمة «نجم للذكاء الاصطناعي». وثائق الواجهة بصيغة OpenAPI على ${openApi} والمصادقة بترويسة Authorization: Bearer ومفتاح يبدأ بـ nj_ سأعطيك إياه.`,
        `Create a custom connector for the “Najem AI” service. Its API is described in OpenAPI at ${openApi} and authentication is an Authorization: Bearer header with a key starting nj_ that I will give you.`,
      ),
      code: JSON.stringify({ schema_version: 1, mcp_servers: { najem: { transport: 'streamable_http', url: mcpUrl, headers: { Authorization: 'Bearer ${NAJEM_KEY}' }, enabled: true, mode: 'optional' } } }, null, 2),
    },
    {
      id: 'other',
      name: t('تطبيق آخر', 'Another app'),
      steps: [
        t('أي مساعد يقبل MCP (Cursor وVS Code وCopilot وLe Chat وغيرها): الرابط العام مع المفتاح في ترويسة Authorization، أو رابطك الشخصي إن لم يقبل ترويسات.', 'Any assistant that takes MCP (Cursor, VS Code, Copilot, Le Chat and others): the general address with the key in the Authorization header, or your personal address if it takes no headers.'),
        t('أي مساعد يقبل إجراءات OpenAPI أو أدوات مخصصة: ملف OpenAPI في القسم التالي بمصادقة Bearer.', 'Any assistant that takes OpenAPI actions or custom tools: the OpenAPI file in the next section, with Bearer authentication.'),
      ],
      code: JSON.stringify({ mcpServers: { najem: { url: mcpUrl, headers: { Authorization: `Bearer ${shownKey}` } } } }, null, 2),
    },
  ];
  const guide = guides.find(g => g.id === chosen) ?? guides[0];

  return (
    <div className="flex flex-col gap-3">
      <span id="assistant-picker" className="text-sm font-semibold">{t('اختر مساعدك', 'Choose your assistant')}</span>
      <div role="tablist" aria-labelledby="assistant-picker" className="flex flex-wrap gap-1.5">
        {guides.map(g => (
          <button
            key={g.id}
            type="button"
            role="tab"
            aria-selected={g.id === guide.id}
            aria-controls="assistant-guide"
            onClick={() => setChosen(g.id)}
            className={cn(
              'rounded-full px-3.5 py-1.5 text-sm transition-colors',
              g.id === guide.id ? 'bg-accent text-night' : 'bg-tint/[0.05] text-mist hover:bg-tint/[0.09] hover:text-ink',
            )}
          >
            {g.name}
          </button>
        ))}
      </div>
      <div id="assistant-guide" role="tabpanel" className="flex flex-col gap-2">
        <ol className="flex list-decimal flex-col gap-1.5 ps-5 text-sm leading-7">
          {guide.steps.map(step => (
            <li key={step}>
              {step.split('`').map((part, i) => (i % 2 ? <code key={i} dir="ltr" className="inline-block rounded bg-night/40 px-1 text-xs">{part}</code> : part))}
            </li>
          ))}
        </ol>
        {guide.message && (
          <div className="flex items-start gap-2 rounded-xl bg-night/40 p-3 shadow-well">
            <p className="min-w-0 flex-1 break-words text-sm leading-7" dir="auto">{guide.message}</p>
            <button type="button" onClick={() => copyMessage(guide.message!)} className="flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-xs text-mist hover:text-ink">
              {copied ? <Check className="h-3.5 w-3.5 text-accent" aria-hidden /> : <Copy className="h-3.5 w-3.5" aria-hidden />}
              {copied ? t('نُسخت', 'Copied') : t('انسخ الرسالة', 'Copy message')}
            </button>
          </div>
        )}
        {guide.code && <pre dir="ltr" className="relative overflow-x-auto whitespace-pre rounded-xl bg-night/40 p-3 text-start text-xs leading-6 shadow-well"><code>{guide.code}</code></pre>}
      </div>
    </div>
  );
}
