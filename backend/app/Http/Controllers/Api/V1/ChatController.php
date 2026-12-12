<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\ChatLog;
use App\Models\OrganizationSetting;
use App\Services\AgentCatalogService;
use App\Services\DocumentText;
use App\Services\Llm\LlmGateway;
use App\Services\Llm\LlmUnavailable;
use App\Services\MemorySearch;
use App\Services\PrivacyGuardService;
use App\Services\Tools\NajemTools;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Najem Bot. Masks the conversation, picks the agents and memory passages that fit the
 * question, and asks a cloud model. A legal question is grounded in the organisation's memory
 * files (more passages, cite them). When no model can answer, it replies from the sources alone
 * and says so.
 */
class ChatController extends Controller
{
    public const MODES = ['chat', 'slides', 'documents', 'search'];

    public const DEPTHS = ['low', 'medium', 'high', 'max'];

    /**
     * Which assistant answers. «نجم بوت» (gov): grounded in the official UAE government sources,
     * read live and cited. «محادثة جديدة» (all): every active model drafts an answer and the first
     * one compares the drafts into the most accurate reply.
     */
    public const ASSISTANTS = ['gov', 'all'];

    // Drafts in an «all models» answer; one more call merges them.
    private const ENSEMBLE_MAX = 3;

    // Characters of attached text sent with the question, by depth.
    private const ATTACHMENT_BUDGET = ['low' => 12000, 'medium' => 30000, 'high' => 60000, 'max' => 120000];

    private const MAX_ATTACHMENT_CHARS = 120000;

    public function __construct(
        private readonly AgentCatalogService $catalog,
        private readonly PrivacyGuardService $privacy,
        private readonly MemorySearch $memory,
        private readonly LlmGateway $llm,
        private readonly DocumentText $documents,
    ) {}

    public function providers(): JsonResponse
    {
        return response()->json([
            'available' => array_map(fn (string $id) => ['id' => $id, 'label' => $this->llm->label($id)], $this->llm->available()),
            'depths' => collect(config('najem_llm.depths'))->map(fn (array $d, string $id) => ['id' => $id, 'label' => $d['label']])->values(),
        ]);
    }

    /** Text of an uploaded Word, Excel, PowerPoint or text file, masked. */
    public function extract(Request $request): JsonResponse
    {
        $request->validate([
            'file' => ['required', 'file', 'max:20480', 'extensions:'.implode(',', DocumentText::EXTENSIONS)],
        ], [
            'file.required' => 'اختر ملفاً.',
            'file.max' => 'الحد الأقصى للملف 20 ميغابايت.',
            'file.extensions' => 'يُقرأ هنا Word وExcel وPowerPoint والنصوص.',
        ]);

        $file = $request->file('file');
        $text = $this->documents->extract($file->getRealPath(), $file->getClientOriginalExtension());
        if ($text === null || $text === '') {
            return response()->json(['message' => 'لم نجد نصاً مقروءاً في هذا الملف.'], 422);
        }

        $truncated = mb_strlen($text) > self::MAX_ATTACHMENT_CHARS;

        return response()->json([
            'name' => $this->privacy->mask($file->getClientOriginalName()),
            'text' => $this->privacy->mask(mb_substr($text, 0, self::MAX_ATTACHMENT_CHARS)),
            'chars' => mb_strlen($text),
            'truncated' => $truncated,
        ]);
    }

    public function reply(Request $request): JsonResponse
    {
        $data = $request->validate([
            'messages' => ['required', 'array', 'min:1', 'max:40'],
            'messages.*.role' => ['required', 'in:user,assistant'],
            'messages.*.content' => ['required', 'string', 'max:20000'],
            'depth' => ['required', 'in:'.implode(',', self::DEPTHS)],
            'mode' => ['required', 'in:'.implode(',', self::MODES)],
            'provider' => ['sometimes', 'nullable', 'in:auto,'.implode(',', LlmGateway::PROVIDERS)],
            'attachments' => ['sometimes', 'array', 'max:5'],
            'attachments.*.name' => ['required', 'string', 'max:200'],
            'attachments.*.text' => ['required', 'string', 'max:'.self::MAX_ATTACHMENT_CHARS],
            'user_id' => ['sometimes', 'nullable', 'integer', 'min:1'],
            // «حساس»: the user asks that nothing in this conversation leaves Najem's server.
            'private' => ['sometimes', 'boolean'],
            'assistant' => ['sometimes', 'nullable', 'in:'.implode(',', self::ASSISTANTS)],
        ], [
            'messages.required' => 'اكتب رسالتك.',
            'messages.*.content.max' => 'الرسالة أطول من المسموح (20 ألف حرف).',
            'attachments.max' => 'يمكن إرفاق خمسة ملفات في الرسالة الواحدة.',
        ]);

        $started = hrtime(true);
        $raw = json_encode($data, JSON_UNESCAPED_UNICODE) ?: '';
        $masked = array_sum($this->privacy->findings($raw)) > 0;
        $data = $this->privacy->maskArray($data);

        $messages = array_map(fn (array $m) => ['role' => $m['role'], 'content' => $m['content']], $data['messages']);
        if (end($messages)['role'] !== 'user') {
            return response()->json(['message' => 'آخر رسالة يجب أن تكون منك.'], 422);
        }
        $question = end($messages)['content'];
        $depth = $data['depth'];
        $mode = $data['mode'];
        $settings = config("najem_llm.depths.$depth");
        $attachments = $data['attachments'] ?? [];

        // Legal material anywhere in the conversation or its files makes the whole request a legal
        // one, grounded in the organisation's memory: a follow-up such as «اختصرها» resends it all.
        $legal = $this->catalog->legalKeywords($this->legalScope($messages, $attachments)) !== [];
        $limits = app(\App\Services\PlanLimits::class);
        if ($legal && ($refusal = $limits->legalRefusal($limits->userOf($request->input('user_id'))))) {
            return response()->json(['message' => $refusal, 'limit' => 'legal'], 403);
        }
        $agents = array_slice($this->catalog->select($question), 0, $settings['agents']);
        $wide = $mode === 'search' || $legal;
        // Memory passages are masked like everything else before they reach a model or the reply.
        $sources = array_map(
            fn (array $source) => ['excerpt' => $this->privacy->mask($source['excerpt'])] + $source,
            $this->memory->search($question, $wide ? max(6, $settings['passages']) : $settings['passages'], array_merge($attachments, $this->workspaceKnowledge($limits->userOf($request->input('user_id')), is_string($question) ? $question : '')), $this->memoryOwner($limits, $request)),
        );

        $system = $this->systemPrompt($mode, $agents, $sources, $attachments, self::ATTACHMENT_BUDGET[$depth], $legal);

        // The account's invoices are offered only for a signed-in account.
        $owner = $limits->userOf($request->input('user_id'));
        $tools = NajemTools::for($owner?->id, is_string($question) ? $question : null);

        $assistant = $data['assistant'] ?? 'gov';
        if ($assistant === 'gov') {
            $tools->withGovSources();
            $system .= "\n".NajemTools::GOV_PROMPT_AR;
        }

        if (($line = $tools->workspacePrompt()) !== '') {
            $system .= "
".$line;
        }

        $answer = null;
        $private = (bool) ($data['private'] ?? false);
        $candidates = $this->candidates($data['provider'] ?? 'auto', $private);
        $models = [];
        if ($assistant === 'all' && count($candidates) > 1) {
            [$answer, $models] = $this->ensemble($candidates, $depth, $system, $messages, $tools);
        }
        if ($answer === null) {
            foreach ($candidates as $provider) {
                try {
                    $answer = $this->llm->complete($provider, $depth, $system, $messages, $tools);
                    break;
                } catch (LlmUnavailable) {
                    continue;
                }
            }
        }
        if ($answer !== null && $models === [] && $answer['provider'] !== ChatLog::PROVIDER_EXTRACTIVE) {
            $models = [$this->llm->label($answer['provider'])];
        }

        $answer ??= [
            'text' => $this->extractive($legal, $sources, $private),
            'provider' => ChatLog::PROVIDER_EXTRACTIVE,
            'model' => null,
        ];

        $latency = (int) ((hrtime(true) - $started) / 1_000_000);
        ChatLog::create([
            'mode' => $mode,
            'depth' => $depth,
            'provider' => $answer['provider'],
            'model' => $answer['model'],
            'legal_context' => $legal,
            'masked' => $masked,
            'attachments' => count($attachments),
            'sources' => count($sources),
            'agents' => array_column($agents, 'id'),
            'latency_ms' => $latency,
        ]);

        return response()->json([
            'answer' => $this->privacy->mask($answer['text']),
            'provider' => $answer['provider'],
            'provider_label' => $answer['provider'] === ChatLog::PROVIDER_EXTRACTIVE ? 'من مصادرك مباشرة' : $this->llm->label($answer['provider']),
            'model' => $answer['model'],
            'depth' => $depth,
            'mode' => $mode,
            'legal_context' => $legal,
            'private' => $private,
            'masked' => $masked,
            'agents' => array_map(fn (array $a) => ['id' => $a['id'], 'name' => $a['name_ar'] ?? $a['id'], 'company' => $a['company'] ?? null], $agents),
            'assistant' => $assistant,
            'models' => $models,
            'sources' => array_merge(
                array_map(fn (array $s) => ['name' => $s['name'], 'excerpt' => mb_substr($s['excerpt'], 0, 400)], $sources),
                array_map(fn (array $p) => ['name' => $p['name'], 'excerpt' => $this->privacy->mask($p['excerpt']), 'url' => $p['url']], $tools->govPages()),
            ),
            'tools' => array_map(fn (array $call) => [
                'name' => $call['name'],
                'label_ar' => $call['label_ar'],
                'label_en' => $call['label_en'],
                'ok' => ! isset($call['output']['error']),
            ], $tools->shownCalls()),
            'latency_ms' => $latency,
        ]);
    }

    /**
     * «All models»: each active model drafts an answer (up to three), then the first available one
     * reads the drafts and writes the single most accurate reply. A model that fails is skipped;
     * with one draft left, that draft is the answer.
     *
     * @param  list<string>  $candidates
     * @return array{0: ?array{text: string, provider: string, model: ?string}, 1: list<string>}
     */
    private function ensemble(array $candidates, string $depth, string $system, array $messages, NajemTools $tools): array
    {
        $drafts = [];
        foreach (array_slice($candidates, 0, self::ENSEMBLE_MAX) as $provider) {
            try {
                $drafts[] = $this->llm->complete($provider, $depth, $system, $messages, $tools);
            } catch (LlmUnavailable) {
                continue;
            }
        }
        $models = array_values(array_unique(array_map(fn (array $d) => $this->llm->label($d['provider']), $drafts)));
        if (count($drafts) < 2) {
            return [$drafts[0] ?? null, $models];
        }
        $review = $system."\n\nكتبت عدة نماذج مسودات للإجابة على آخر رسالة من المستخدم. قارن بينها: خذ ما تتفق عليه، ورجّح عند الاختلاف ما تسنده الأدوات أو المصادر، وصحّح أي خطأ، ثم اكتب إجابة واحدة نهائية هي الأدق والأوضح. لا تذكر المسودات ولا النماذج في إجابتك.";
        foreach ($drafts as $i => $draft) {
            $review .= "\n\n<draft n=\"".($i + 1)."\">\n".mb_substr($draft['text'], 0, 12000)."\n</draft>";
        }
        foreach ($candidates as $provider) {
            try {
                // The merge reads the drafts; the tools already ran for them.
                return [$this->llm->complete($provider, $depth, $review, $messages, null), $models];
            } catch (LlmUnavailable) {
                continue;
            }
        }

        return [$drafts[0], $models];
    }

    /** Everything this request would send to a model: every message, and each file's name and text. */
    private function legalScope(array $messages, array $attachments): string
    {
        $parts = array_column($messages, 'content');
        foreach ($attachments as $file) {
            $parts[] = $file['name'];
            $parts[] = $file['text'];
        }

        return implode("\n", $parts);
    }

    /** @return list<string> */
    private function candidates(string $chosen, bool $private = false): array
    {
        // «حساس»: the conversation is not sent to any model. Najem answers from the
        // organisation's own files on its server.
        if ($private) {
            return [];
        }
        $available = $this->llm->available();
        if ($chosen !== 'auto' && in_array($chosen, $available, true)) {
            return array_values(array_unique([$chosen, ...$available]));
        }

        return $available;
    }

    /** Whose memory files this answer may read: the account's, the administrators', or none. */
    private function memoryOwner(\App\Services\PlanLimits $limits, Request $request): int|false|null
    {
        $memory = $limits->memory($limits->userOf($request->input('user_id')));

        return $memory['included'] ? $memory['owner'] : false;
    }

    private function systemPrompt(string $mode, array $agents, array $sources, array $attachments, int $budget, bool $legal = false): string
    {
        $org = OrganizationSetting::query()->first();
        $orgLine = $org?->organization_name
            ? "تعمل لصالح منشأة «{$org->organization_name}»".($org->emirate ? " في إمارة {$org->emirate}" : '').'.'
            : 'تعمل لصالح منشأة في دولة الإمارات العربية المتحدة.';

        $task = match ($mode) {
            'slides' => "المطلوب عرض تقديمي. اكتب كل شريحة بعنوان من المستوى الثاني بالشكل «## الشريحة N: العنوان» ثم من ثلاث إلى خمس نقاط قصيرة، وأضف بعدها سطراً يبدأ بـ «ملاحظات المتحدث:». من ست إلى اثنتي عشرة شريحة ما لم يُطلب غير ذلك.",
            'documents' => 'المطلوب مستند رسمي جاهز للاستخدام: عنوان، ثم أقسام بعناوين واضحة، بلغة عربية فصيحة مهنية تناسب الجهات في الإمارات. اترك الحقول المجهولة بين قوسين مربعين مثل [اسم الطرف الثاني].',
            'search' => 'المطلوب إجابة مبنية على المصادر المرقمة أدناه فقط. اذكر رقم المصدر بين قوسين مربعين بعد كل معلومة مثل [2]. إن لم تكفِ المصادر فقل ذلك صراحة ولا تخمّن.',
            default => 'أجب بإيجاز ووضوح، وابدأ بالجواب المباشر ثم التفاصيل عند الحاجة.',
        };

        $lines = [
            'أنت «نجم بوت»، مساعد منصة نجم للذكاء الاصطناعي. '.$orgLine,
            'اكتب بالعربية ما لم يكتب المستخدم بلغة أخرى. استخدم الدرهم الإماراتي للمبالغ، وضريبة القيمة المضافة 5%، والتقويم الميلادي.',
            'المعلومات الشخصية في النص مخفية عمداً (مثل 784-****-*******- أو AE** ***)؛ لا تحاول استنتاجها.',
            'إن تعلّق السؤال بالقانون أو الضرائب أو العمل فاذكر أن الإجابة إرشادية وأن القرار النهائي يُراجع مع مختص مرخّص في الدولة.',
            $task,
            NajemTools::PROMPT_AR,
        ];
        if ($legal) {
            $lines[] = 'هذا سؤال قانوني. اعتمد أولاً على مصادر ذاكرة المنشأة المرقمة أدناه، واذكر رقم المصدر واسم الملف بعد كل معلومة مأخوذة منها. أكمل بما تعرفه من قوانين دولة الإمارات، واذكر اسم القانون أو المرسوم ورقمه فقط حين تكون متأكداً منه. إن لم تجد سنداً في المصادر فقل ذلك صراحة، ولا تخترع مواد أو أرقام قوانين أو أحكاماً.';
        }

        array_push($lines, ...$this->catalog->briefLines($agents));

        if ($sources !== []) {
            $lines[] = "\nمصادر من ملفات المنشأة والمرفقات (مرقمة):";
            foreach ($sources as $i => $source) {
                $lines[] = '['.($i + 1)."] ({$source['name']})\n{$source['excerpt']}";
            }
        }

        if ($attachments !== [] && $mode !== 'search') {
            $lines[] = "\nالملفات المرفقة بالرسالة:";
            $share = intdiv($budget, max(1, count($attachments)));
            foreach ($attachments as $file) {
                $text = mb_substr($file['text'], 0, $share);
                $cut = mb_strlen($file['text']) > $share ? "\n[… بقية الملف لم تُرسل]" : '';
                $lines[] = "<file name=\"{$file['name']}\">\n{$text}{$cut}\n</file>";
            }
        }

        return implode("\n", $lines);
    }

    private function extractive(bool $legal, array $sources, bool $private = false): string
    {
        $intro = $private
            ? 'طلبت أن تبقى هذه المحادثة داخل خادم نجم، فلم تُرسل إلى أي نموذج لغوي. هذه أقرب المقاطع من ملفاتك ومرفقاتك:'
            : ($legal
                ? 'هذا سؤال قانوني، ولم يتمكن نجم من الوصول إلى النموذج اللغوي الآن، لذلك هذه أقرب المقاطع من ذاكرة منشأتك ومرفقاتك:'
                : 'لم يُضبط نموذج لغوي بعد على الخادم (Claude أو OpenAI أو Gemini أو OpenRouter)، لذلك هذه أقرب المقاطع من ملفاتك ومرفقاتك:');

        if ($sources === []) {
            if ($private) {
                return 'طلبت أن تبقى هذه المحادثة داخل خادم نجم، فلم تُرسل إلى أي نموذج لغوي، ولم نجد في ملفاتك ما يجيب عن السؤال. ألغِ خيار «حساس» إن كان السؤال لا يحتاجه، أو أضف المستندات ذات الصلة في الإعدادات.';
            }

            return $legal
                ? 'هذا سؤال قانوني، ولم يتمكن نجم من الوصول إلى النموذج اللغوي الآن، ولم نجد في ذاكرة منشأتك ما يجيب عنه. أضف العقود أو المستندات ذات الصلة في الإعدادات ثم أعد السؤال.'
                : 'لم يُضبط نموذج لغوي بعد على الخادم، ولم نجد في ملفاتك ما يجيب عن السؤال. يمكن للمسؤول إضافة مفتاح Claude أو OpenAI أو Gemini أو OpenRouter، أو رفع ملفات الذاكرة من الإعدادات.';
        }

        $parts = [$intro];
        foreach (array_slice($sources, 0, 5) as $i => $source) {
            $parts[] = '['.($i + 1)."] {$source['name']}\n".mb_substr($source['excerpt'], 0, 500);
        }

        return implode("\n\n", $parts);
    }

    /**
     * With the «knowledge index» automation on, the workspace documents that match the question are
     * searched with the memory files, so answers can cite them. Only documents the person may see.
     *
     * @return list<array{name: string, text: string}>
     */
    private function workspaceKnowledge(?\App\Models\User $user, string $question): array
    {
        $ws = $user ? \App\Services\Workspace\Workspace::of($user) : null;
        if ($ws === null || $question === '' || ! $ws->can('docs.read')) {
            return [];
        }
        $index = \App\Models\WorkspaceAutomation::query()->where('workspace_id', $ws->id)->where('key', 'knowledge_index')->where('enabled', true)->first();
        if ($index === null || ! ($index->settings['chat_grounding'] ?? true)) {
            return [];
        }

        return array_map(fn (array $hit) => ['name' => 'مستند: '.$hit['doc']->title, 'text' => mb_substr($hit['doc']->text, 0, 20000)],
            app(\App\Services\Docs\DocService::class)->search($ws, $question, 5, null, true));
    }
}
