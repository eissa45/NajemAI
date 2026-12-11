<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\AutomationRun;
use App\Models\AutomationWorkflow;
use App\Models\NajemApiKey;
use App\Services\AgentCatalogService;
use App\Services\PlanLimits;
use App\Services\WorkflowRunner;
use App\Services\WorkflowSynthesizer;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * An account's own saved workflows. The BFF sends the signed-in account's id and whether it
 * is an administrator; nothing here trusts the browser. Workflows saved before accounts
 * existed have no owner and are kept with the administrators.
 */
class WorkflowController extends Controller
{
    public function __construct(
        private readonly WorkflowSynthesizer $synthesizer,
        private readonly AgentCatalogService $catalog,
        private readonly PlanLimits $limits,
        private readonly WorkflowRunner $runner,
    ) {}

    public function index(Request $request): JsonResponse
    {
        $actor = $this->actor($request);
        $request->validate(['page' => ['sometimes', 'integer', 'min:1']]);
        $page = $this->owned($actor)->latest('id')->paginate(10);

        return response()->json([
            'data' => collect($page->items())->map(fn (AutomationWorkflow $w) => $this->row($w)),
            'page' => $page->currentPage(),
            'last_page' => $page->lastPage(),
            'total' => $page->total(),
        ]);
    }

    public function update(Request $request, int $workflow): JsonResponse
    {
        $actor = $this->actor($request);
        $data = $request->validate([
            'name' => ['sometimes', 'nullable', 'string', 'max:120'],
            'prompt' => ['sometimes', 'string', 'min:3', 'max:4000'],
            'threshold_aed' => ['sometimes', 'integer', 'min:0', 'max:100000000'],
            'trigger' => ['sometimes', 'in:'.implode(',', AutomationWorkflow::TRIGGERS)],
            'notify' => ['sometimes', 'in:'.implode(',', AutomationWorkflow::NOTIFY)],
            'active' => ['sometimes', 'boolean'],
        ], ['prompt.min' => 'اكتب وصفاً واضحاً لسير العمل.']);
        $record = $this->owned($actor)->findOrFail($workflow);

        if (array_key_exists('name', $data)) {
            $record->name = trim((string) $data['name']) ?: null;
        }

        $prompt = isset($data['prompt']) ? trim($data['prompt']) : $record->prompt_masked;
        $threshold = $data['threshold_aed'] ?? $record->threshold_aed;
        if ($prompt !== $record->prompt_masked || $threshold !== $record->threshold_aed) {
            // The description or the limit changed: build the steps again from the new values.
            $result = $this->synthesizer->synthesize($prompt, $record->engine === 'ollama_local' && ! $record->legal_context, $threshold);
            // Turning a saved workflow into a legal one needs a plan that includes legal questions.
            $becomesLocal = $result['engine']['mode'] === 'ollama_local' && $record->engine !== 'ollama_local';
            $owner = $actor['admin'] ? null : $this->limits->userOf($actor['id']);
            if ($becomesLocal && ($refusal = $this->limits->legalRefusal($owner))) {
                return response()->json(['message' => $refusal, 'limit' => 'legal'], 403);
            }
            $record->fill([
                'prompt_masked' => $result['prompt_masked'],
                'engine' => $result['engine']['mode'],
                'engine_model' => $result['engine']['model'],
                'legal_context' => $result['legal_context'],
                'threshold_aed' => $result['threshold_aed'],
                'agents' => array_column($result['agents'], 'id'),
                'dag' => ['stages' => $result['stages'], 'edges' => $result['edges']],
            ]);
        }
        foreach (['trigger', 'notify', 'active'] as $field) {
            if (array_key_exists($field, $data)) {
                $record->{$field} = $data[$field];
            }
        }
        if ($record->active) {
            $record->ensureWebhookToken();
        }
        if ($record->isDirty(['trigger', 'active']) || ($record->active && $record->isScheduled() && $record->next_run_at === null)) {
            $record->syncSchedule();
        }
        $record->save();

        return response()->json($this->row($record));
    }

    /** Runs the workflow now, with optional text from the user. */
    public function run(Request $request, int $workflow): JsonResponse
    {
        $actor = $this->actor($request);
        $data = $request->validate([
            'text' => ['sometimes', 'nullable', 'string', 'max:20000'],
            'amount_aed' => ['sometimes', 'nullable', 'numeric', 'min:0', 'max:100000000'],
        ]);
        // Through a personal key (public API or MCP), the key must allow running.
        if ($request->filled('key_id')) {
            $key = NajemApiKey::query()->whereKey((int) $request->input('key_id'))->where('user_id', $actor['id'])->whereNull('revoked_at')->first();
            if (! $key || ! $key->allows('workflows:run')) {
                return response()->json(['message' => 'هذا المفتاح للقراءة فقط، ولا يستطيع تشغيل سير العمل.', 'scope' => 'workflows:run'], 403);
            }
        }
        $record = $this->owned($actor)->findOrFail($workflow);
        if ($refusal = $this->runner->refusal($record)) {
            return response()->json(['message' => $refusal, 'limit' => 'runs'], 429);
        }
        $run = $this->runner->run($record, 'manual', $data['text'] ?? null, isset($data['amount_aed']) ? (float) $data['amount_aed'] : null);

        return response()->json(['run' => $this->runRow($run), 'workflow' => $this->row($record->refresh())], 201);
    }

    /** The workflow's last runs, newest first. */
    public function runs(Request $request, int $workflow): JsonResponse
    {
        $record = $this->owned($this->actor($request))->findOrFail($workflow);

        return response()->json([
            'data' => $record->runs()->latest('id')->limit(10)->get()->map(fn (AutomationRun $run) => $this->runRow($run))->values(),
        ]);
    }

    /**
     * A call to the workflow's webhook address. The token in the address is the only credential,
     * so an unknown, switched-off or scheduled workflow answers the same way.
     */
    public function hook(Request $request, string $token): JsonResponse
    {
        $data = $request->validate([
            'text' => ['sometimes', 'nullable', 'string', 'max:20000'],
            'amount_aed' => ['sometimes', 'nullable', 'numeric', 'min:0', 'max:100000000'],
            'data' => ['sometimes', 'array'],
        ]);
        $record = AutomationWorkflow::query()->where('webhook_token', $token)->where('active', true)->first();
        if (! $record) {
            return response()->json(['message' => 'هذا الرابط غير مفعّل.'], 404);
        }
        if ($refusal = $this->runner->refusal($record)) {
            return response()->json(['message' => $refusal], 429);
        }
        $run = $this->runner->run(
            $record,
            'webhook',
            $data['text'] ?? null,
            isset($data['amount_aed']) ? (float) $data['amount_aed'] : null,
            $data['data'] ?? [],
        );

        return response()->json(['run_id' => $run->id, 'status' => $run->status], 202);
    }

    public function destroy(Request $request, int $workflow): JsonResponse
    {
        $this->owned($this->actor($request))->findOrFail($workflow)->delete();

        return response()->json(['deleted' => true]);
    }

    /** @return array{id: int, admin: bool} */
    private function actor(Request $request): array
    {
        $data = $request->validate([
            'user_id' => ['required', 'integer', 'min:1'],
            'admin' => ['sometimes', 'boolean'],
        ]);

        return ['id' => (int) $data['user_id'], 'admin' => (bool) ($data['admin'] ?? false)];
    }

    /** @param array{id: int, admin: bool} $actor */
    private function owned(array $actor): Builder
    {
        return AutomationWorkflow::query()->where(function (Builder $query) use ($actor) {
            $query->where('user_id', $actor['id']);
            if ($actor['admin']) {
                $query->orWhereNull('user_id');
            }
        });
    }

    private function row(AutomationWorkflow $workflow): array
    {
        return [
            'id' => $workflow->id,
            'name' => $workflow->name,
            'prompt' => $workflow->prompt_masked,
            'engine' => $workflow->engine,
            'legal_context' => $workflow->legal_context,
            'threshold_aed' => $workflow->threshold_aed,
            'status' => $workflow->status,
            'trigger' => $workflow->trigger ?? 'upload',
            'notify' => $workflow->notify ?? 'whatsapp',
            'active' => (bool) $workflow->active,
            // Only ever sent to the workflow's owner: it is the webhook's credential.
            'webhook_token' => $workflow->active ? $workflow->webhook_token : null,
            'next_run_at' => $workflow->next_run_at?->toIso8601String(),
            'last_run_at' => $workflow->last_run_at?->toIso8601String(),
            'agents' => collect($workflow->agents ?? [])->map(fn (string $id) => [
                'id' => $id,
                'name_ar' => $this->catalog->find($id)['name_ar'] ?? $id,
                'name_en' => $this->catalog->find($id)['name_en'] ?? $id,
                'skills' => $this->catalog->find($id)['skills'] ?? [],
            ])->values(),
            'created_at' => $workflow->created_at?->toIso8601String(),
            'updated_at' => $workflow->updated_at?->toIso8601String(),
        ];
    }

    private function runRow(AutomationRun $run): array
    {
        return [
            'id' => $run->id,
            'source' => $run->source,
            'status' => $run->status,
            'decision' => $run->decision,
            'amount_aed' => $run->amount_aed,
            'provider' => $run->provider,
            'output' => $run->output_masked,
            'skills' => $run->skills,
            'notified' => $run->notified,
            'latency_ms' => $run->latency_ms,
            'decided_at' => $run->decided_at?->toIso8601String(),
            'created_at' => $run->created_at?->toIso8601String(),
        ];
    }
}
