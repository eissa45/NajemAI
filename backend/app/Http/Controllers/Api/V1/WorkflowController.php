<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\AutomationWorkflow;
use App\Services\AgentCatalogService;
use App\Services\PlanLimits;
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
            // Turning a saved workflow into a legal one needs a plan that includes the local model.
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
        $record->save();

        return response()->json($this->row($record));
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
            'agents' => collect($workflow->agents ?? [])->map(fn (string $id) => [
                'id' => $id,
                'name_ar' => $this->catalog->find($id)['name_ar'] ?? $id,
            ])->values(),
            'created_at' => $workflow->created_at?->toIso8601String(),
            'updated_at' => $workflow->updated_at?->toIso8601String(),
        ];
    }
}
