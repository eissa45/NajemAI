<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\ProviderKey;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Language-model keys, managed from the admin panel. The BFF checks the admin session first.
 * Keys are written here and never read back: the panel sees only where a key comes from and
 * its last four characters.
 */
class ProviderKeyController extends Controller
{
    private const LABELS = ['anthropic' => 'Claude', 'openai' => 'OpenAI', 'gemini' => 'Gemini', 'openrouter' => 'OpenRouter'];

    public function index(): JsonResponse
    {
        $stored = ProviderKey::query()->get()->keyBy('provider');

        return response()->json(['data' => array_map(fn (string $id) => [
            'provider' => $id,
            'label' => self::LABELS[$id],
            'source' => ProviderKey::sourceFor($id),
            'last4' => $stored->get($id)?->last4,
            'updated_by' => $stored->get($id)?->updated_by,
            'updated_at' => $stored->get($id)?->updated_at?->toIso8601String(),
        ], ProviderKey::PROVIDERS)]);
    }

    public function update(Request $request, string $provider): JsonResponse
    {
        abort_unless(in_array($provider, ProviderKey::PROVIDERS, true), 404);
        $data = $request->validate([
            'key' => ['required', 'string', 'min:20', 'max:400', 'regex:/^[A-Za-z0-9_\-.:]+$/'],
            'by' => ['nullable', 'email', 'max:190'],
        ], ['key.min' => 'المفتاح أقصر من المعتاد.', 'key.regex' => 'المفتاح يحتوي على رموز غير متوقعة.']);

        ProviderKey::query()->updateOrCreate(
            ['provider' => $provider],
            ['secret' => $data['key'], 'last4' => substr($data['key'], -4), 'updated_by' => $data['by'] ?? null],
        );

        return $this->index();
    }

    public function destroy(string $provider): JsonResponse
    {
        abort_unless(in_array($provider, ProviderKey::PROVIDERS, true), 404);
        ProviderKey::query()->where('provider', $provider)->delete();

        return $this->index();
    }
}
