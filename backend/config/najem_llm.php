<?php

/*
 * Cloud language models behind Najem Bot. Keys stay on this server; the browser never
 * sees them. A provider without a key is skipped. Every text is masked by
 * PrivacyGuardService before it leaves, and prompts with a legal context never leave:
 * they go to the local Ollama model or get an extractive answer.
 *
 * Depth (قليل / متوسط / قوي / قوي جداً) picks the model tier, the reasoning effort,
 * how many agents take part and how many memory passages are read.
 */

$list = fn (string $value): array => array_values(array_filter(array_map('trim', explode(',', $value))));

// A base URL may be given with or without its version suffix (.../v1, .../v1beta); the paths add it.
$base = fn (string $url): string => (string) preg_replace('#/v1(beta)?$#', '', rtrim($url, '/'));

return [

    // Tried in this order when the user leaves the choice to Najem.
    'order' => $list((string) env('NAJEM_LLM_ORDER', 'anthropic,openai,gemini')),

    // Where legal questions and legal workflows go. 'memory' (default): the cloud models above,
    // grounded in the organisation's memory files; everything is masked first. 'local': only the
    // local Ollama model (uae-court), so legal material never leaves the server.
    'legal_route' => env('NAJEM_LEGAL_ROUTE', 'memory') === 'local' ? 'local' : 'memory',

    'timeout' => (int) env('NAJEM_LLM_TIMEOUT', 180),

    'max_output_tokens' => (int) env('NAJEM_LLM_MAX_OUTPUT_TOKENS', 16000),

    'providers' => [
        'anthropic' => [
            'label' => 'Claude',
            'key' => env('ANTHROPIC_API_KEY'),
            'base_url' => $base((string) env('ANTHROPIC_BASE_URL', 'https://api.anthropic.com')),
            'version' => env('ANTHROPIC_VERSION', '2026-10-21'),
            // One model for every depth; depth sets the effort level instead.
            'models' => [
                'low' => env('ANTHROPIC_MODEL_LOW', env('ANTHROPIC_MODEL', 'claude-opus-5-5')),
                'medium' => env('ANTHROPIC_MODEL_MEDIUM', env('ANTHROPIC_MODEL', 'claude-opus-5-5')),
                'high' => env('ANTHROPIC_MODEL_HIGH', env('ANTHROPIC_MODEL', 'claude-opus-5-5')),
                'max' => env('ANTHROPIC_MODEL_MAX', env('ANTHROPIC_MODEL', 'claude-opus-5-5')),
            ],
        ],
        'openai' => [
            'label' => 'OpenAI',
            'key' => env('OPENAI_API_KEY'),
            'base_url' => $base((string) env('OPENAI_BASE_URL', 'https://api.openai.com')),
            'models' => [
                'low' => env('OPENAI_MODEL_LOW', 'gpt-6-luna'),
                'medium' => env('OPENAI_MODEL_MEDIUM', 'gpt-6.2-sol'),
                'high' => env('OPENAI_MODEL_HIGH', 'gpt-6.2-sol'),
                'max' => env('OPENAI_MODEL_MAX', 'gpt-6.2-astra'),
            ],
        ],
        'gemini' => [
            'label' => 'Gemini',
            'key' => env('GEMINI_API_KEY'),
            'base_url' => $base((string) env('GEMINI_BASE_URL', 'https://generativelanguage.googleapis.com')),
            'models' => [
                'low' => env('GEMINI_MODEL_LOW', 'gemini-4-hydrogen'),
                'medium' => env('GEMINI_MODEL_MEDIUM', 'gemini-4-hydrogen'),
                'high' => env('GEMINI_MODEL_HIGH', 'gemini-4-neon'),
                'max' => env('GEMINI_MODEL_MAX', 'gemini-4-carbon'),
            ],
        ],
        // One key for many vendors' models. "openrouter/auto" lets OpenRouter pick the model.
        'openrouter' => [
            'label' => 'OpenRouter',
            'key' => env('OPENROUTER_API_KEY'),
            'base_url' => $base((string) env('OPENROUTER_BASE_URL', 'https://openrouter.ai/api')),
            'models' => [
                'low' => env('OPENROUTER_MODEL_LOW', env('OPENROUTER_MODEL', 'openrouter/auto')),
                'medium' => env('OPENROUTER_MODEL_MEDIUM', env('OPENROUTER_MODEL', 'openrouter/auto')),
                'high' => env('OPENROUTER_MODEL_HIGH', env('OPENROUTER_MODEL', 'openrouter/auto')),
                'max' => env('OPENROUTER_MODEL_MAX', env('OPENROUTER_MODEL', 'openrouter/auto')),
            ],
        ],
    ],

    'depths' => [
        'low' => ['label' => 'قليل', 'effort' => 'low', 'agents' => 1, 'passages' => 0],
        'medium' => ['label' => 'متوسط', 'effort' => 'medium', 'agents' => 2, 'passages' => 4],
        'high' => ['label' => 'قوي', 'effort' => 'high', 'agents' => 3, 'passages' => 8],
        'max' => ['label' => 'قوي جداً', 'effort' => 'xhigh', 'agents' => 4, 'passages' => 14],
    ],
];
