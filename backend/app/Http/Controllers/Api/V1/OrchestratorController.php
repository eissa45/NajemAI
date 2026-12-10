<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\AutomationWorkflow;
use App\Services\AgentCatalogService;
use App\Services\PlanLimits;
use App\Services\WorkflowSynthesizer;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class OrchestratorController extends Controller
{
    public function __construct(
        private readonly WorkflowSynthesizer $synthesizer,
        private readonly AgentCatalogService $catalog,
        private readonly PlanLimits $limits,
    ) {}

    public function synthesize(Request $request): JsonResponse
    {
        $data = $request->validate([
            'prompt' => ['required', 'string', 'min:3', 'max:4000'],
            'force_local_ollama' => ['sometimes', 'boolean'],
            'threshold_aed' => ['sometimes', 'nullable', 'integer', 'min:0', 'max:100000000'],
            'agent_ids' => ['sometimes', 'array', 'max:4'],
            'agent_ids.*' => ['string', 'regex:/^(FIN|LGL|OPS|MKT|RE)-\d{3}$/'],
            'trigger' => ['sometimes', 'in:'.implode(',', AutomationWorkflow::TRIGGERS)],
            'notify' => ['sometimes', 'in:'.implode(',', AutomationWorkflow::NOTIFY)],
            // Set by the BFF from the session, so the workflow shows in its owner's settings.
            'user_id' => ['sometimes', 'nullable', 'integer', 'min:1'],
        ]);

        $user = $this->limits->userOf($data['user_id'] ?? null);
        if ($refusal = $this->limits->workflowRefusal($user)) {
            return response()->json(['message' => $refusal, 'limit' => 'workflows'], 403);
        }

        $result = $this->synthesizer->synthesize(
            $data['prompt'],
            (bool) ($data['force_local_ollama'] ?? false),
            isset($data['threshold_aed']) ? (int) $data['threshold_aed'] : null,
            $data['agent_ids'] ?? [],
        );

        // A workflow that runs on the local legal model needs a plan that includes it.
        if ($result['engine']['mode'] === 'ollama_local' && ($refusal = $this->limits->legalRefusal($user))) {
            return response()->json(['message' => $refusal, 'limit' => 'legal'], 403);
        }

        $workflow = AutomationWorkflow::create([
            'user_id' => $data['user_id'] ?? null,
            'prompt_masked' => $result['prompt_masked'],
            'engine' => $result['engine']['mode'],
            'engine_model' => $result['engine']['model'],
            'legal_context' => $result['legal_context'],
            'threshold_aed' => $result['threshold_aed'],
            'agents' => array_column($result['agents'], 'id'),
            'dag' => ['stages' => $result['stages'], 'edges' => $result['edges']],
            'trigger' => $data['trigger'] ?? 'upload',
            'notify' => $data['notify'] ?? 'whatsapp',
        ]);

        return response()->json(['workflow_id' => $workflow->id] + $result, 201);
    }

    public function catalog(): JsonResponse
    {
        return response()->json([
            'companies' => $this->catalog->companies(),
            'agent_count' => count($this->catalog->agents()),
            'agents' => $this->catalog->agents(),
        ]);
    }
}
