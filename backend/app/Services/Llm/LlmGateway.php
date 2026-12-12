<?php

namespace App\Services\Llm;

use App\Models\ProviderKey;
use App\Services\Cost\CostScope;
use App\Services\Tools\NajemTools;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;

/**
 * One call shape for Claude, OpenAI, Gemini and OpenRouter over plain HTTPS. Given Najem's tools,
 * the model may call them for up to NajemTools::MAX_ROUNDS rounds before it must answer.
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

    public function label(string $provider): string
    {
        return (string) config("najem_llm.providers.$provider.label", $provider);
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
    public function complete(string $provider, string $depth, string $system, array $messages, ?NajemTools $tools = null): array
    {
        // Every provider here is a paid API: refused, before any request, inside a zero-budget run.
        CostScope::current()->assertPaidApiAllowed("llm $provider");
        $model = $this->model($provider, $depth);
        // The tools check a date against what the person actually wrote.
        // The latest message is kept apart: a step that replaces saved data needs the person's yes in it.
        $said = array_values(array_map(
            fn (array $m) => is_string($m['content'] ?? null) ? $m['content'] : (json_encode($m['content'] ?? '', JSON_UNESCAPED_UNICODE) ?: ''),
            array_filter($messages, fn ($m) => is_array($m) && ($m['role'] ?? null) === 'user'),
        ));
        $tools?->heard(implode("\n", $said), $said === [] ? null : $said[count($said) - 1]);

        try {
            $text = match ($provider) {
                'anthropic' => $this->anthropic($model, $depth, $system, $messages, $tools),
                'openai' => $this->openai($model, $depth, $system, $messages, $tools),
                'gemini' => $this->gemini($model, $system, $messages, $tools),
                'openrouter' => $this->openrouter($model, $depth, $system, $messages, $tools),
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

    /** A tool's answer as the JSON text the model reads. */
    private function toolResult(NajemTools $tools, string $name, mixed $arguments): string
    {
        if (is_string($arguments)) {
            $arguments = json_decode($arguments, true);
        }

        return json_encode($tools->call($name, is_array($arguments) ? $arguments : []), JSON_UNESCAPED_UNICODE) ?: '{}';
    }

    private function anthropic(string $model, string $depth, string $system, array $messages, ?NajemTools $tools): string
    {
        $config = config('najem_llm.providers.anthropic');
        $conversation = $messages;
        for ($round = 0; ; $round++) {
            $last = $tools === null || $round >= NajemTools::MAX_ROUNDS;
            $body = [
                'model' => $model,
                'max_tokens' => $this->maxTokens(),
                'system' => $system,
                'messages' => $conversation,
                'thinking' => ['type' => 'adaptive'],
                'output_config' => ['effort' => config("najem_llm.depths.$depth.effort", 'medium')],
                'fallbacks' => 'default',
            ];
            if ($tools !== null) {
                $body['tools'] = array_map(fn (array $t) => ['name' => $t['name'], 'description' => $t['description'], 'input_schema' => $t['parameters']], $tools->definitions());
                if ($last) {
                    $body['tool_choice'] = ['type' => 'none'];
                }
            }
            $response = Http::timeout($this->timeout())
                ->withHeaders([
                    'x-api-key' => ProviderKey::secretFor('anthropic'),
                    'anthropic-version' => $config['version'],
                    // Server-side fallback when a safety classifier declines the request.
                    'anthropic-beta' => 'server-side-fallback-2026-07-01',
                ])
                ->acceptJson()
                ->post($config['base_url'].'/v1/messages', $body);

            $this->check($response, 'anthropic');

            $stop = $response->json('stop_reason');
            if ($stop === 'refusal') {
                Log::info('llm.refusal', ['provider' => 'anthropic', 'category' => $response->json('stop_details.category')]);
                throw new LlmUnavailable('refusal');
            }

            $content = $response->json('content', []);
            $uses = array_values(array_filter($content, fn ($block) => ($block['type'] ?? null) === 'tool_use'));
            if ($stop === 'tool_use' && $uses !== [] && ! $last) {
                // The assistant turn goes back as it came, thinking blocks included.
                $conversation[] = ['role' => 'assistant', 'content' => $content];
                $conversation[] = ['role' => 'user', 'content' => array_map(fn (array $use) => [
                    'type' => 'tool_result',
                    'tool_use_id' => $use['id'],
                    'content' => $this->toolResult($tools, (string) $use['name'], $use['input'] ?? []),
                ], $uses)];

                continue;
            }

            return collect($content)
                ->where('type', 'text')
                ->pluck('text')
                ->implode("\n\n");
        }
    }

    private function openai(string $model, string $depth, string $system, array $messages, ?NajemTools $tools): string
    {
        $config = config('najem_llm.providers.openai');
        $input = array_map(fn (array $m) => ['role' => $m['role'], 'content' => $m['content']], $messages);
        for ($round = 0; ; $round++) {
            $last = $tools === null || $round >= NajemTools::MAX_ROUNDS;
            $body = [
                'model' => $model,
                'instructions' => $system,
                'input' => $input,
                'max_output_tokens' => $this->maxTokens(),
                'reasoning' => ['effort' => $depth === 'max' ? 'high' : config("najem_llm.depths.$depth.effort", 'medium')],
                'store' => false,
            ];
            if ($tools !== null) {
                $body['tools'] = array_map(fn (array $t) => ['type' => 'function', 'name' => $t['name'], 'description' => $t['description'], 'parameters' => $t['parameters']], $tools->definitions());
                // Nothing is stored, so the reasoning travels with the conversation between rounds.
                $body['include'] = ['reasoning.encrypted_content'];
                if ($last) {
                    $body['tool_choice'] = 'none';
                }
            }
            $response = Http::timeout($this->timeout())
                ->withToken((string) ProviderKey::secretFor('openai'))
                ->acceptJson()
                ->post($config['base_url'].'/v1/responses', $body);

            $this->check($response, 'openai');

            $output = $response->json('output', []);
            $calls = array_values(array_filter($output, fn ($item) => ($item['type'] ?? null) === 'function_call'));
            if ($calls !== [] && ! $last) {
                array_push($input, ...$output);
                foreach ($calls as $call) {
                    $input[] = ['type' => 'function_call_output', 'call_id' => $call['call_id'], 'output' => $this->toolResult($tools, (string) $call['name'], $call['arguments'] ?? '{}')];
                }

                continue;
            }

            $parts = [];
            foreach ($output as $item) {
                foreach ($item['content'] ?? [] as $content) {
                    if (($content['type'] ?? null) === 'output_text' && is_string($content['text'] ?? null)) {
                        $parts[] = $content['text'];
                    }
                }
            }

            return implode("\n\n", $parts);
        }
    }

    private function gemini(string $model, string $system, array $messages, ?NajemTools $tools): string
    {
        $config = config('najem_llm.providers.gemini');
        $contents = array_map(fn (array $m) => [
            'role' => $m['role'] === 'assistant' ? 'model' : 'user',
            'parts' => [['text' => $m['content']]],
        ], $messages);
        for ($round = 0; ; $round++) {
            $last = $tools === null || $round >= NajemTools::MAX_ROUNDS;
            $body = [
                'systemInstruction' => ['parts' => [['text' => $system]]],
                'contents' => $contents,
                'generationConfig' => ['maxOutputTokens' => $this->maxTokens()],
            ];
            if ($tools !== null) {
                $body['tools'] = [['functionDeclarations' => array_map(fn (array $t) => ['name' => $t['name'], 'description' => $t['description'], 'parameters' => $t['parameters']], $tools->definitions())]];
                $body['toolConfig'] = ['functionCallingConfig' => ['mode' => $last ? 'NONE' : 'AUTO']];
            }
            $response = Http::timeout($this->timeout())
                ->withHeaders(['x-goog-api-key' => ProviderKey::secretFor('gemini')])
                ->acceptJson()
                ->post($config['base_url'].'/v1beta/models/'.rawurlencode($model).':generateContent', $body);

            $this->check($response, 'gemini');

            $parts = $response->json('candidates.0.content.parts', []);
            $calls = array_values(array_filter($parts, fn ($part) => isset($part['functionCall']['name'])));
            if ($calls !== [] && ! $last) {
                // The model's turn goes back whole, so its thought signatures stay with it.
                $contents[] = ['role' => 'model', 'parts' => $parts];
                $contents[] = ['role' => 'user', 'parts' => array_map(fn (array $part) => ['functionResponse' => [
                    'name' => $part['functionCall']['name'],
                    'response' => json_decode($this->toolResult($tools, (string) $part['functionCall']['name'], $part['functionCall']['args'] ?? []), true) ?: [],
                ]], $calls)];

                continue;
            }

            return collect($parts)
                ->filter(fn ($part) => is_string($part['text'] ?? null) && ! ($part['thought'] ?? false))
                ->pluck('text')
                ->implode('');
        }
    }

    /** OpenRouter speaks the chat-completions shape and routes to the model named, or picks one. */
    private function openrouter(string $model, string $depth, string $system, array $messages, ?NajemTools $tools): string
    {
        $config = config('najem_llm.providers.openrouter');
        $effort = config("najem_llm.depths.$depth.effort", 'medium');
        $conversation = array_merge(
            [['role' => 'system', 'content' => $system]],
            array_map(fn (array $m) => ['role' => $m['role'], 'content' => $m['content']], $messages),
        );
        for ($round = 0; ; $round++) {
            $last = $tools === null || $round >= NajemTools::MAX_ROUNDS;
            $body = [
                'model' => $model,
                'messages' => $conversation,
                'reasoning' => ['effort' => in_array($effort, ['low', 'medium'], true) ? $effort : 'high'],
            ];
            if ($tools !== null) {
                $body['tools'] = array_map(fn (array $t) => ['type' => 'function', 'function' => ['name' => $t['name'], 'description' => $t['description'], 'parameters' => $t['parameters']]], $tools->definitions());
                if ($last) {
                    $body['tool_choice'] = 'none';
                }
            }
            $ask = fn (int $maxTokens): Response => Http::timeout($this->timeout())
                ->withToken((string) ProviderKey::secretFor('openrouter'))
                ->acceptJson()
                ->post($config['base_url'].'/v1/chat/completions', $body + ['max_tokens' => $maxTokens]);

            $response = $ask($this->maxTokens());
            // A small balance cannot cover the full answer length: ask once more for what it can.
            if ($response->status() === 402
                && preg_match('/can only afford (\d+)/', (string) $response->json('error.message'), $m)
                && (int) $m[1] >= self::OPENROUTER_MIN_TOKENS) {
                Log::info('llm.shortened', ['provider' => 'openrouter', 'max_tokens' => (int) $m[1]]);
                $response = $ask((int) $m[1]);
            }

            $this->check($response, 'openrouter');

            $message = $response->json('choices.0.message', []);
            $calls = $message['tool_calls'] ?? [];
            if (is_array($calls) && $calls !== [] && ! $last) {
                $conversation[] = $message;
                foreach ($calls as $call) {
                    $conversation[] = [
                        'role' => 'tool',
                        'tool_call_id' => $call['id'],
                        'content' => $this->toolResult($tools, (string) ($call['function']['name'] ?? ''), $call['function']['arguments'] ?? '{}'),
                    ];
                }

                continue;
            }

            $content = $message['content'] ?? null;

            return is_string($content) ? $content : '';
        }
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
