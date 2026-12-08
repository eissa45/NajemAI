<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Services\PlanLimits;
use App\Services\PrivacyGuardService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Throwable;

/**
 * Bridge to the sovereign `uae-court` model on a local Ollama daemon.
 *
 * Legal material stays on the machine that runs Ollama. Failures are answered
 * with a polite Arabic message; the daemon's own error text is only logged.
 */
class OllamaProxyController extends Controller
{
    private const UNAVAILABLE = 'النموذج القضائي المحلي غير متاح حالياً. يرجى المحاولة لاحقاً.';

    public function __construct(private readonly PrivacyGuardService $privacy, private readonly PlanLimits $limits) {}

    public function generate(Request $request): JsonResponse
    {
        $data = $request->validate([
            'prompt' => ['required', 'string', 'min:3', 'max:20000'],
            'system' => ['sometimes', 'nullable', 'string', 'max:4000'],
            'user_id' => ['sometimes', 'nullable', 'integer', 'min:1'],
        ]);
        if ($refusal = $this->limits->legalRefusal($this->limits->userOf($data['user_id'] ?? null))) {
            return response()->json(['message' => $refusal, 'limit' => 'legal'], 403);
        }

        $config = config('najem_orchestrator.ollama');

        try {
            $response = Http::timeout($config['timeout'])->acceptJson()->post($config['base_url'].'/api/generate', array_filter([
                'model' => $config['model'],
                'prompt' => $this->privacy->mask($data['prompt']),
                'system' => $data['system'] ?? null,
                'stream' => false,
            ], fn ($value) => $value !== null));
        } catch (Throwable $e) {
            Log::warning('uae-court request failed', ['error' => $e->getMessage()]);

            return response()->json(['message' => self::UNAVAILABLE], 503);
        }

        if ($response->failed() || ! is_string($response->json('response'))) {
            Log::warning('uae-court request was refused', ['status' => $response->status()]);

            return response()->json(['message' => self::UNAVAILABLE], 503);
        }

        return response()->json([
            'engine' => 'ollama_local',
            'model' => $config['model'],
            'response' => $response->json('response'),
        ]);
    }

    public function health(): JsonResponse
    {
        $config = config('najem_orchestrator.ollama');

        try {
            $response = Http::timeout(3)->acceptJson()->get($config['base_url'].'/api/tags');
        } catch (Throwable) {
            return response()->json(['daemon' => false, 'model' => false, 'model_name' => $config['model']]);
        }

        $names = collect($response->json('models', []))->pluck('name')->filter()->all();
        $present = collect($names)->contains(fn (string $name): bool => $name === $config['model'] || str_starts_with($name, $config['model'].':'));

        return response()->json([
            'daemon' => $response->successful(),
            'model' => $response->successful() && $present,
            'model_name' => $config['model'],
        ]);
    }
}
