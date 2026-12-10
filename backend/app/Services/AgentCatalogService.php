<?php

namespace App\Services;

use RuntimeException;

/**
 * The 189-agent registry of the five Najem companies.
 *
 * The registry lives in resources/data/najem-agent-catalog.json, which the
 * Next.js app imports as well, so the server and the browser score prompts
 * against the same agents and keywords. lib/agents/semanticRouter.ts mirrors
 * normalize() and select(); change both together.
 */
final class AgentCatalogService
{
    public const EXPECTED_AGENT_COUNT = 189;

    /** @var array<string, mixed>|null */
    private ?array $catalog = null;

    public function __construct(private readonly ?string $path = null) {}

    /** @return array<string, mixed> */
    public function catalog(): array
    {
        if ($this->catalog !== null) {
            return $this->catalog;
        }

        $file = $this->path ?? resource_path('data/najem-agent-catalog.json');
        $catalog = json_decode((string) file_get_contents($file), true, 64, JSON_THROW_ON_ERROR);

        if (count($catalog['agents'] ?? []) !== self::EXPECTED_AGENT_COUNT) {
            throw new RuntimeException('Agent catalog does not hold '.self::EXPECTED_AGENT_COUNT.' agents.');
        }

        return $this->catalog = $catalog;
    }

    /** @return list<array<string, mixed>> */
    public function agents(?string $company = null): array
    {
        $agents = $this->catalog()['agents'];

        return $company === null
            ? $agents
            : array_values(array_filter($agents, fn (array $agent): bool => $agent['company'] === $company));
    }

    /** @return list<array<string, mixed>> */
    public function companies(): array
    {
        return $this->catalog()['companies'];
    }

    /** @return array<string, mixed> */
    public function routing(): array
    {
        return $this->catalog()['routing'];
    }

    /**
     * The skills library: each skill is an instruction given to the model when an agent
     * that holds it takes part.
     *
     * @return list<array{id: string, name_ar: string, name_en: string, guide_ar: string}>
     */
    public function skills(): array
    {
        return $this->catalog()['skills'] ?? [];
    }

    /**
     * The skills these agents bring, the core skill first, each once.
     *
     * @param  list<array<string, mixed>>  $agents
     * @return list<array{id: string, name_ar: string, name_en: string, guide_ar: string}>
     */
    public function skillsFor(array $agents): array
    {
        $byId = array_column($this->skills(), null, 'id');
        $wanted = [$this->routing()['core_skill'] ?? 'core-method'];
        foreach ($agents as $agent) {
            foreach ($agent['skills'] ?? [] as $id) {
                $wanted[] = $id;
            }
        }

        return array_values(array_filter(array_map(fn (string $id) => $byId[$id] ?? null, array_unique($wanted))));
    }

    /**
     * The agents and their skills as lines of a system prompt, in Arabic.
     *
     * @param  list<array<string, mixed>>  $agents
     * @return list<string>
     */
    public function briefLines(array $agents): array
    {
        if ($agents === []) {
            return [];
        }
        $byId = array_column($this->skills(), null, 'id');
        $lines = ["\nوكلاء نجم المكلّفون بهذا الطلب — أجب بخبرتهم:"];
        foreach ($agents as $agent) {
            $names = array_map(fn (string $id) => $byId[$id]['name_ar'] ?? $id, $agent['skills'] ?? []);
            $lines[] = '- '.($agent['name_ar'] ?? $agent['id']).($names !== [] ? ' (مهاراته: '.implode('، ', $names).')' : '');
        }
        $lines[] = "\nالمهارات المفعّلة — اتبعها:";
        foreach ($this->skillsFor($agents) as $skill) {
            $lines[] = "- {$skill['name_ar']}: {$skill['guide_ar']}";
        }

        return $lines;
    }

    /** @return array<string, mixed>|null */
    public function find(string $id): ?array
    {
        foreach ($this->agents() as $agent) {
            if ($agent['id'] === $id) {
                return $agent;
            }
        }

        return null;
    }

    /**
     * Legal or judicial keywords found in the prompt.
     *
     * @return list<string>
     */
    public function legalKeywords(string $prompt): array
    {
        $text = self::normalize($prompt);

        return array_values(array_filter(
            $this->routing()['legal_keywords'],
            fn (string $keyword): bool => str_contains($text, self::normalize($keyword)),
        ));
    }

    /**
     * Scores every agent against the prompt and returns the best 1 to 4.
     *
     * Each keyword found in the prompt is worth 3 points; in a legal context the
     * matched agents of the legal company gain one more, so they win ties.
     *
     * @param  list<string>  $pinned  agent ids chosen by the user, kept first
     * @return list<array<string, mixed>>
     */
    public function select(string $prompt, array $pinned = []): array
    {
        $text = self::normalize($prompt);
        $legal = $this->legalKeywords($prompt) !== [];
        $max = (int) $this->routing()['max_agents'];

        $scored = [];
        foreach ($this->agents() as $index => $agent) {
            $matched = array_values(array_filter(
                $agent['keywords'],
                fn (string $keyword): bool => str_contains($text, self::normalize($keyword)),
            ));
            if ($matched === []) {
                continue;
            }
            $score = 3 * count($matched) + ($legal && $agent['company'] === 'legal' ? 1 : 0);
            $scored[] = ['agent' => $agent + ['score' => $score, 'matched' => $matched], 'index' => $index];
        }

        usort($scored, fn (array $a, array $b): int => [$b['agent']['score'], $a['index']] <=> [$a['agent']['score'], $b['index']]);

        $chosen = [];
        foreach (array_slice(array_unique($pinned), 0, $max) as $id) {
            if ($agent = $this->find($id)) {
                $chosen[$id] = $agent + ['score' => 0, 'matched' => [], 'pinned' => true];
            }
        }
        foreach ($scored as $row) {
            if (count($chosen) >= $max) {
                break;
            }
            $chosen[$row['agent']['id']] ??= $row['agent'];
        }

        if ($chosen === []) {
            $fallback = $this->find($this->routing()['fallback_agent']);
            $chosen[$fallback['id']] = $fallback + ['score' => 0, 'matched' => []];
        }

        return array_values($chosen);
    }

    /**
     * Lower-cases and folds the Arabic letter forms people type interchangeably,
     * so «المحكمة» matches «محكمه» and «أمر» matches «امر».
     */
    public static function normalize(string $text): string
    {
        $text = mb_strtolower($text, 'UTF-8');
        $text = preg_replace('/[\x{064B}-\x{0652}\x{0640}]/u', '', $text) ?? $text;

        return strtr($text, ['أ' => 'ا', 'إ' => 'ا', 'آ' => 'ا', 'ة' => 'ه', 'ى' => 'ي']);
    }
}
