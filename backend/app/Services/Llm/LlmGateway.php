<?php

namespace App\Services\Llm;

use App\Models\ProviderKey;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;

/**
 * One call shape for Claude, OpenAI, Gemini and OpenRouter over plain HTTPS, plus the local
 * Ollama model.
 * Callers pass text that is already masked. Errors never carry provider text to the user:
 * they are logged here and reported as LlmUnavailable.
 */
final class LlmGateway
{
    public const PROVIDERS = ['anthropic', 'openai', 'gemini', 'openrouter'];

    // Below this an answer is too short to be worth sending.
    private const OPENROUTER_MIN_TOKENS = 256;

    /** Providers that have a key, in the configured order. */
    public function available(): array
    {
        $order = array_values(array_intersect(config('najem_llm.order'), self::PROVIDERS));
        foreach (self::PROVIDERS as $id) {
            if (! in_array($id, $order, true)) {
                $order[] = $id;
            }
        }

        return array_values(array_filter($order, fn (string $id) => ProviderKey::secretFor($id) !== null));
    }

    /** True when legal material must stay on the local model (NAJEM_LEGAL_ROUTE=local). */
    public function legalIsLocal(): bool
    {
        return config('najem_llm.legal_route') === 'local';
    }

    /** Where a legal question goes: the local model only, or the cloud models with the organisation's memory. */
    public function legalProviders(): array
    {
        return $this->legalIsLocal() ? ['ollama'] : $this->available();
    }

    public function label(string $provider): string
    {
        return $provider === 'ollama' ? 'نموذج نجم المحلي' : (string) config("najem_llm.providers.$provider.label", $provider);
    }

    public function model(string $provider, string $depth): string
    {
        return (string) config("najem_llm.providers.$provider.models.$depth");
    }

    /**
     * @param  list<array{role: 'user'|'assistant', content: string}>  $messages
     * @return array{text: string, provider: string, model: string}
     *
     * @throws LlmUnavailable
     */
    public function complete(string $provider, string $depth, string $system, array $messages): array
    {
        $model = $provider === 'ollama' ? (string) config('najem_orchestrator.ollama.model') : $this->model($provider, $depth);

        try {
            $text = match ($provider) {
                'anthropic' => $this->anthropic($model, $depth, $system, $messages),
                'openai' => $this->openai($model, $depth, $system, $messages),
                'gemini' => $this->gemini($model, $system, $messages),
                'openrouter' => $this->openrouter($model, $depth, $system, $messages),
                'ollama' => $this->ollama($model, $system, $messages),
                default => throw new LlmUnavailable("unknown provider $provider"),
            };
        } catch (ConnectionException $e) {
            Log::warning('llm.unreachable', ['provider' => $provider, 'error' => $e->getMessage()]);
            throw new LlmUnavailable('unreachable', previous: $e);
        }

        $text = trim($text);
        if ($text === '') {
            throw new LlmUnavailable("$provider returned no text");
        }

        return ['text' => $text, 'provider' => $provider, 'model' => $model];
    }

    private function anthropic(string $model, string $depth, string $system, array $messages): string
    {
        $config = config('najem_llm.providers.anthropic');
        $response = Http::timeout($this->timeout())
            ->withHeaders([
                'x-api-key' => ProviderKey::secretFor('anthropic'),
                'anthropic-version' => $config['version'],
                // Server-side fallback when a safety classifier declines the request.
                'anthropic-beta' => 'server-side-fallback-2026-07-01',
            ])
            ->acceptJson()
            ->post($config['base_url'].'/v1/messages', [
                'model' => $model,
                'max_tokens' => $this->maxTokens(),
                'system' => $system,
                'messages' => $messages,
                'thinking' => ['type' => 'adaptive'],
                'output_config' => ['effort' => config("najem_llm.depths.$depth.effort", 'medium')],
                'fallbacks' => 'default',
            ]);

        $this->check($response, 'anthropic');

        $stop = $response->json('stop_reason');
        if ($stop === 'refusal') {
            Log::info('llm.refusal', ['provider' => 'anthropic', 'category' => $response->json('stop_details.category')]);
            throw new LlmUnavailable('refusal');
        }

        return collect($response->json('content', []))
            ->where('type', 'text')
            ->pluck('text')
            ->implode("\n\n");
    }

    private function openai(string $model, string $depth, string $system, array $messages): string
    {
        $config = config('najem_llm.providers.openai');
        $response = Http::timeout($this->timeout())
            ->withToken((string) ProviderKey::secretFor('openai'))
            ->acceptJson()
            ->post($config['base_url'].'/v1/responses', [
                'model' => $model,
                'instructions' => $system,
                'input' => array_map(fn (array $m) => ['role' => $m['role'], 'content' => $m['content']], $messages),
                'max_output_tokens' => $this->maxTokens(),
                'reasoning' => ['effort' => $depth === 'max' ? 'high' : config("najem_llm.depths.$depth.effort", 'medium')],
                'store' => false,
            ]);

        $this->check($response, 'openai');

        $parts = [];
        foreach ($response->json('output', []) as $item) {
            foreach ($item['content'] ?? [] as $content) {
                if (($content['type'] ?? null) === 'output_text' && is_string($content['text'] ?? null)) {
                    $parts[] = $content['text'];
                }
            }
        }

        return implode("\n\n", $parts);
    }

    private function gemini(string $model, string $system, array $messages): string
    {
        $config = config('najem_llm.providers.gemini');
        $response = Http::timeout($this->timeout())
            ->withHeaders(['x-goog-api-key' => ProviderKey::secretFor('gemini')])
            ->acceptJson()
            ->post($config['base_url'].'/v1beta/models/'.rawurlencode($model).':generateContent', [
                'systemInstruction' => ['parts' => [['text' => $system]]],
                'contents' => array_map(fn (array $m) => [
                    'role' => $m['role'] === 'assistant' ? 'model' : 'user',
                    'parts' => [['text' => $m['content']]],
                ], $messages),
                'generationConfig' => ['maxOutputTokens' => $this->maxTokens()],
            ]);

        $this->check($response, 'gemini');

        return collect($response->json('candidates.0.content.parts', []))
            ->filter(fn ($part) => is_string($part['text'] ?? null) && ! ($part['thought'] ?? false))
            ->pluck('text')
            ->implode('');
    }

    /** OpenRouter speaks the chat-completions shape and routes to the model named, or picks one. */
    private function openrouter(string $model, string $depth, string $system, array $messages): string
    {
        $config = config('najem_llm.providers.openrouter');
        $effort = config("najem_llm.depths.$depth.effort", 'medium');
        $ask = fn (int $maxTokens): Response => Http::timeout($this->timeout())
            ->withToken((string) ProviderKey::secretFor('openrouter'))
            ->acceptJson()
            ->post($config['base_url'].'/v1/chat/completions', [
                'model' => $model,
                'messages' => array_merge(
                    [['role' => 'system', 'content' => $system]],
                    array_map(fn (array $m) => ['role' => $m['role'], 'content' => $m['content']], $messages),
                ),
                'max_tokens' => $maxTokens,
                'reasoning' => ['effort' => in_array($effort, ['low', 'medium'], true) ? $effort : 'high'],
            ]);

        $response = $ask($this->maxTokens());
        // A small balance cannot cover the full answer length: ask once more for what it can.
        if ($response->status() === 402
            && preg_match('/can only afford (\d+)/', (string) $response->json('error.message'), $m)
            && (int) $m[1] >= self::OPENROUTER_MIN_TOKENS) {
            Log::info('llm.shortened', ['provider' => 'openrouter', 'max_tokens' => (int) $m[1]]);
            $response = $ask((int) $m[1]);
        }

        $this->check($response, 'openrouter');

        $content = $response->json('choices.0.message.content');

        return is_string($content) ? $content : '';
    }

    private function ollama(string $model, string $system, array $messages): string
    {
        $config = config('najem_orchestrator.ollama');
        $response = Http::timeout($config['timeout'])
            ->acceptJson()
            ->post($config['base_url'].'/api/chat', [
                'model' => $model,
                'stream' => false,
                'messages' => array_merge([['role' => 'system', 'content' => $system]], $messages),
            ]);

        $this->check($response, 'ollama');

        return (string) $response->json('message.content', '');
    }

    /** @throws LlmUnavailable */
    private function check(Response $response, string $provider): void
    {
        if ($response->successful()) {
            return;
        }
        // Status and error type only: the body can echo the prompt.
        Log::warning('llm.failed', [
            'provider' => $provider,
            'status' => $response->status(),
            'type' => $response->json('error.type') ?? $response->json('error.status') ?? $response->json('error.code'),
        ]);
        throw new LlmUnavailable("$provider answered {$response->status()}");
    }

    private function timeout(): int
    {
        return max(10, (int) config('najem_llm.timeout', 180));
    }

    private function maxTokens(): int
    {
        return max(256, (int) config('najem_llm.max_output_tokens', 16000));
    }
}
