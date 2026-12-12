<?php

namespace App\Services;

use App\Models\AutomationRun;
use App\Models\AutomationWorkflow;
use App\Models\OrganizationSetting;
use App\Mail\NajemMail;
use App\Models\User;
use App\Services\Llm\LlmGateway;
use App\Services\Llm\LlmUnavailable;
use App\Services\Outputs\OutputFiles;
use App\Services\Outputs\OutputKinds;
use App\Services\Workspace\Workspace;
use App\Services\Tools\NajemTools;
use Illuminate\Mail\Message;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Mail;
use Throwable;

/**
 * Runs a saved workflow for real, the same six stages the builder shows:
 * trigger → privacy guard → agents (with their skills) → decision gate → saved run → notification.
 *
 * Input is masked before anything else sees it. A workflow in a legal context runs on the cloud
 * models grounded in the organisation's memory. The agents also read the passages of the
 * organisation's memory files that fit the task, when the owner's plan includes them. Amounts above the workflow's limit wait for approval: the approver is asked
 * on WhatsApp and nothing is marked done. Every run is recorded, including the failed ones.
 */
final class WorkflowRunner
{
    // Mailers that keep mail on the server instead of sending it.
    private const NOT_SENDING = ['log', 'array'];

    // Memory passages read for one run, and how much of the task and input is used to find them.
    private const MEMORY_PASSAGES = 6;

    private const MEMORY_QUERY_CHARS = 4000;

    public function __construct(
        private readonly AgentCatalogService $catalog,
        private readonly PrivacyGuardService $privacy,
        private readonly LlmGateway $llm,
        private readonly WhatsAppEscalationService $whatsapp,
        private readonly PlanLimits $limits,
        private readonly MemorySearch $memory,
        private readonly ResultWebhook $webhook,
    ) {}

    /** Why this workflow may not run now, or null. */
    public function refusal(AutomationWorkflow $workflow): ?string
    {
        $owner = $workflow->user_id ? User::query()->find($workflow->user_id) : null;
        if ($workflow->engine === 'ollama_local' && $workflow->user_id && ($refusal = $this->limits->legalRefusal($owner))) {
            return $refusal;
        }
        $max = (int) config('najem_orchestrator.max_runs_per_day', 24);
        $today = AutomationRun::query()
            ->where('workflow_id', $workflow->id)
            ->where('created_at', '>=', now()->subDay())
            ->count();

        return $today >= $max ? "بلغ سير العمل حد التشغيل اليومي ({$max} مرة). حاول غداً." : null;
    }

    /** @param array<string, mixed> $data fields sent with a webhook call */
    public function run(AutomationWorkflow $workflow, string $source, ?string $text = null, ?float $amount = null, array $data = []): AutomationRun
    {
        $started = hrtime(true);
        $input = trim(implode("\n", array_filter([
            $text,
            $data !== [] ? json_encode($data, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT) : null,
        ])));
        $input = $this->privacy->mask(mb_substr($input, 0, 20000));
        $amount ??= $this->amountIn($data);

        $agents = array_values(array_filter(array_map(fn (string $id) => $this->catalog->find($id), $workflow->agents ?? [])));
        $skills = $this->catalog->skillsFor($agents);
        $sources = $this->memorySources($workflow, $input);

        $tools = NajemTools::for($workflow->user_id ? (int) $workflow->user_id : null, $workflow->prompt_masked.' '.$input, 'automation', $workflow->id);
        $answer = null;
        foreach ($this->llm->available() as $provider) {
            try {
                $answer = $this->llm->complete($provider, 'medium', trim($this->systemPrompt($workflow, $agents, $sources)."\n".$tools->workspacePrompt()), [
                    ['role' => 'user', 'content' => $input !== '' ? $input : $this->scheduledAsk($workflow)],
                ], $tools);
                break;
            } catch (LlmUnavailable) {
                continue;
            }
        }

        $threshold = (int) $workflow->threshold_aed;
        $escalate = $amount !== null && $threshold > 0 && $amount > $threshold;
        $status = match (true) {
            $answer === null => AutomationRun::FAILED,
            $escalate => AutomationRun::PENDING_APPROVAL,
            default => AutomationRun::COMPLETED,
        };
        $output = $answer !== null
            ? $this->privacy->mask($answer['text']).$this->memoryNote($sources)
            : 'لم يعمل سير العمل: لم يُضبط نموذج لغوي على الخادم بعد. يستطيع المسؤول إضافته من لوحة الإدارة.';

        $run = AutomationRun::create([
            'workflow_id' => $workflow->id,
            'user_id' => $workflow->user_id,
            'source' => $source,
            'status' => $status,
            'decision' => $amount === null ? null : ($escalate ? InvoiceCalculator::ESCALATE_WHATSAPP : InvoiceCalculator::AUTO_PASS),
            'amount_aed' => $amount,
            'provider' => $answer['provider'] ?? null,
            'model' => $answer['model'] ?? null,
            'input_masked' => $input !== '' ? $input : null,
            'output_masked' => $output,
            'agents' => array_column($agents, 'id'),
            'skills' => array_column($skills, 'id'),
            'notified' => [],
            'latency_ms' => (int) ((hrtime(true) - $started) / 1_000_000),
        ]);

        $notified = $this->notify($workflow, $run);
        if ($escalate && $answer !== null) {
            $notified['approver'] = $this->whatsapp->toApprover($this->approvalText($workflow, $run), ['workflow_id' => $workflow->id, 'run_id' => $run->id]);
        }
        $run->update(['notified' => $notified]);

        $workflow->last_run_at = now();
        if ($workflow->status === 'draft') {
            $workflow->status = 'live';
        }
        $workflow->syncSchedule();
        $workflow->save();

        return $run;
    }

    /** @return array<string, string> channel => sent | not_configured | missing | failed | not_in_plan */
    private function notify(AutomationWorkflow $workflow, AutomationRun $run): array
    {
        $owner = $workflow->user_id ? User::query()->find($workflow->user_id) : null;
        $result = [];
        $body = $this->summary($workflow, $run);

        if (in_array($workflow->notify, ['email', 'both'], true)) {
            $result['email'] = $this->email($owner, $workflow, $run);
        }
        if (in_array($workflow->notify, ['whatsapp', 'both'], true)) {
            $result['whatsapp'] = match (true) {
                $owner === null || blank($owner->najem_phone) => 'missing',
                ! $this->limits->whatsappAllowed($owner) => 'not_in_plan',
                default => $this->whatsapp->send((string) $owner->najem_phone, $body, ['workflow_id' => $workflow->id, 'run_id' => $run->id]),
            };
        }

        // The owner's own receiving address (Settings → Connect Najem), whatever the channel choice.
        if ($owner?->najem_webhook_url) {
            $result['webhook'] = $this->webhook->deliver($owner, 'run.finished', [
                'workflow' => ['id' => $workflow->id, 'name' => $workflow->name],
                'run' => [
                    'id' => $run->id,
                    'source' => $run->source,
                    'status' => $run->status,
                    'decision' => $run->decision,
                    'amount_aed' => $run->amount_aed,
                    'output' => $run->output_masked,
                    'created_at' => $run->created_at?->toIso8601String(),
                ],
            ]);
        }

        return $result;
    }

    private function email(?User $owner, AutomationWorkflow $workflow, AutomationRun $run): string
    {
        $address = $owner?->najem_contact_email ?: $owner?->email;
        if (! $address) {
            return 'missing';
        }
        if (in_array(config('mail.default'), self::NOT_SENDING, true)) {
            return WhatsAppEscalationService::NOT_CONFIGURED;
        }
        try {
            Mail::to($address)->send($this->resultMail($owner, $workflow, $run));
        } catch (Throwable $e) {
            Log::warning('Workflow result email was not accepted', ['workflow_id' => $workflow->id, 'error' => class_basename($e)]);

            return WhatsAppEscalationService::FAILED;
        }

        return WhatsAppEscalationService::SENT;
    }

    /**
     * The result email: Najem's layout, the result itself, and the result as a file in the format of
     * its kind (Word for contracts, Excel for invoices, a PDF report…). Without the file engine, or
     * for a file too large to attach, the message still goes out and links to the outputs box.
     */
    public function resultMail(?User $owner, AutomationWorkflow $workflow, AutomationRun $run): NajemMail
    {
        $name = $this->title($workflow);
        $output = (string) $run->output_masked;
        $heading = preg_match('/^\s{0,3}#{1,3}\s+(.+)$/mu', $output, $m) ? trim($m[1], " *_\t") : $name;
        [$status, $tone] = match ($run->status) {
            AutomationRun::COMPLETED => ['اكتمل', 'done'],
            AutomationRun::PENDING_APPROVAL => ['ينتظر موافقتك: المبلغ '.number_format((float) $run->amount_aed, 2).' درهم يتجاوز حد الاعتماد', 'waiting'],
            default => ['لم يكتمل', 'failed'],
        };
        $file = null;
        $files = app(OutputFiles::class);
        if ($owner && trim($output) !== '' && $files->available()) {
            try {
                $kind = OutputKinds::ofText($name, (string) $workflow->prompt_masked);
                $made = $files->make([
                    'title' => $heading,
                    'subtitle' => $name,
                    'markdown' => $output,
                    'date' => $run->created_at?->copy()->setTimezone('Asia/Dubai')->locale('ar')->translatedFormat('j F Y، g:i a') ?? '',
                ], OutputFiles::formatFor($kind), Workspace::of($owner)->id);
                if ($made['bytes'] <= (int) config('najem_engines.export.attach_max_mb', 8) * 1024 * 1024) {
                    $file = $made;
                }
            } catch (Throwable $e) {
                Log::warning('Workflow result file was not built', ['workflow_id' => $workflow->id, 'error' => class_basename($e)]);
            }
        }
        $site = rtrim((string) config('najem_mail.site_url'), '/');

        return new NajemMail(
            mailSubject: 'نجم — '.$heading,
            heading: $heading,
            lead: 'نتيجة سير العمل «'.$name.'»'.($file ? '، والملف مرفق بهذه الرسالة.' : '.'),
            resultText: trim($output) !== '' ? $output : 'لم يكتمل هذا التشغيل ولم يكتب الوكلاء نتيجة. يمكنك تشغيله مرة أخرى من حسابك.',
            status: $status,
            statusTone: $tone,
            button: ['label' => 'افتح صندوق المخرجات', 'url' => $site.'/ar/outputs'],
            file: $file,
        );
    }

    /**
     * The passages of the owner's memory files that share the most words with the task and this
     * run's input. None when the plan does not include memory files. Masked like any other input.
     *
     * @return list<array{name: string, excerpt: string, score: int}>
     */
    private function memorySources(AutomationWorkflow $workflow, string $input): array
    {
        $owner = $workflow->user_id ? User::query()->find($workflow->user_id) : null;
        if ($workflow->user_id && $owner === null) {
            return [];
        }
        $memory = $this->limits->memory($owner);
        if (! $memory['included']) {
            return [];
        }
        $query = mb_substr($workflow->prompt_masked."\n".$input, 0, self::MEMORY_QUERY_CHARS);

        return array_map(
            fn (array $source) => ['excerpt' => $this->privacy->mask($source['excerpt'])] + $source,
            $this->memory->search($query, self::MEMORY_PASSAGES, [], $memory['owner']),
        );
    }

    /** A closing line naming the memory files the run read, so the owner can see the link at work. */
    private function memoryNote(array $sources): string
    {
        $names = array_values(array_unique(array_column($sources, 'name')));

        return $names === [] ? '' : "\n\nالملفات التي قُرئت من ذاكرة المنشأة: ".implode('، ', $names).'.';
    }

    private function systemPrompt(AutomationWorkflow $workflow, array $agents, array $sources = []): string
    {
        $org = OrganizationSetting::query()->first();
        $lines = [
            'أنت فريق وكلاء نجم للذكاء الاصطناعي، تنفّذ سير عمل مؤتمتاً لصالح '.($org?->organization_name ? "منشأة «{$org->organization_name}»" : 'منشأة في دولة الإمارات العربية المتحدة').'.',
            "مهمة سير العمل كما وصفها صاحبه:\n«{$workflow->prompt_masked}»",
            'اكتب بالعربية تقريراً منظماً قابلاً للتنفيذ: الخلاصة أولاً، ثم ما أنجزه كل وكيل، ثم جدول بالأرقام إن وُجدت، ثم الإجراءات التالية ومن يتولاها.',
            'المبالغ بالدرهم الإماراتي، وضريبة القيمة المضافة 5%. المعلومات الشخصية مخفية عمداً؛ لا تحاول استنتاجها.',
            'لا تنفّذ دفعاً ولا ترسل شيئاً خارج نجم؛ اقترح فقط، فالتنفيذ يمر بموافقة بشرية.',
            'إن تعلّق الأمر بالقانون أو الضرائب أو العمل فاذكر أن الناتج إرشادي ويراجعه مختص مرخّص.',
            NajemTools::PROMPT_AR,
        ];
        if ((int) $workflow->threshold_aed > 0) {
            $lines[] = 'حد الاعتماد التلقائي '.number_format((int) $workflow->threshold_aed).' درهم؛ نبّه بوضوح إلى أي مبلغ يتجاوزه.';
        }

        // 'ollama_local' is the stored marker for a legal workflow; it no longer means a local model.
        if ($workflow->engine === 'ollama_local') {
            $lines[] = 'هذا سير عمل قانوني: اعتمد أولاً على مقاطع ذاكرة المنشأة واذكر اسم الملف، واذكر اسم القانون أو المرسوم ورقمه فقط حين تكون متأكداً منه، ولا تخترع مواد أو أرقام قوانين. إن لم تجد سنداً فقل ذلك صراحة.';
        }

        $lines = array_merge($lines, $this->catalog->briefLines($agents));
        if ($sources !== []) {
            $lines[] = "\nمقاطع من ملفات المنشأة وذاكرتها (مرقمة). استند إليها حيث تتصل بالمهمة واذكر اسم الملف، ولا تنسب إليها ما ليس فيها:";
            foreach ($sources as $i => $source) {
                $lines[] = '['.($i + 1)."] ({$source['name']})\n{$source['excerpt']}";
            }
        }

        return implode("\n", $lines);
    }

    private function scheduledAsk(AutomationWorkflow $workflow): string
    {
        $when = now()->setTimezone(AutomationWorkflow::TIMEZONE)->format('Y-m-d');

        return "هذا تشغيل مجدول بتاريخ {$when}. نفّذ مهمة سير العمل الآن على ما لديك، وقدّم التقرير الدوري، واذكر البيانات التي تحتاجها في المرة القادمة.";
    }

    private function summary(AutomationWorkflow $workflow, AutomationRun $run): string
    {
        $state = match ($run->status) {
            AutomationRun::COMPLETED => 'اكتمل',
            AutomationRun::PENDING_APPROVAL => 'ينتظر الموافقة: المبلغ '.number_format((float) $run->amount_aed, 2).' درهم يتجاوز حد الاعتماد',
            default => 'تعذّر',
        };

        return implode("\n", [
            'نجم للذكاء الاصطناعي — نتيجة سير العمل',
            'سير العمل: '.$this->title($workflow),
            'الحالة: '.$state,
            '',
            mb_substr((string) $run->output_masked, 0, 3000),
            '',
            'التفاصيل الكاملة في حسابك على نجم.',
        ]);
    }

    private function approvalText(AutomationWorkflow $workflow, AutomationRun $run): string
    {
        return implode("\n", [
            'نجم للذكاء الاصطناعي — طلب اعتماد',
            'سير العمل: '.$this->title($workflow),
            'المبلغ: '.number_format((float) $run->amount_aed, 2).' درهم',
            'السبب: يتجاوز حد الاعتماد التلقائي ('.number_format((int) $workflow->threshold_aed).' درهم).',
            'يرجى المراجعة من لوحة نجم.',
        ]);
    }

    private function title(AutomationWorkflow $workflow): string
    {
        return $workflow->name ?: mb_substr((string) $workflow->prompt_masked, 0, 60);
    }

    /** An amount sent with a webhook call: grand_total_aed, amount_aed, total or amount. */
    private function amountIn(array $data): ?float
    {
        foreach (['grand_total_aed', 'amount_aed', 'total', 'amount'] as $key) {
            if (isset($data[$key]) && is_numeric($data[$key])) {
                return round((float) $data[$key], 2);
            }
        }

        return null;
    }
}
