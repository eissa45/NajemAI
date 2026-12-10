<?php

namespace App\Services;

use App\Models\MemoryFile;
// Explicit, so the staging app can keep this service in another namespace.
use App\Services\AgentCatalogService;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Storage;

/**
 * Finds the passages of the organisation's memory files that share the most words with a
 * question. Plain word overlap, no embeddings: enough to ground answers in the user's own
 * documents without sending them anywhere to be indexed.
 */
final class MemorySearch
{
    private const PASSAGE_CHARS = 700;

    public function __construct(private readonly DocumentText $documents) {}

    /**
     * Ranks passages from the memory files and from any attachments given with the question.
     *
     * @param  list<array{name: string, text: string}>  $extra  attachments, searched with the files
     * @param  int|false|null  $owner  whose files to read: an account id, null for the administrators' own, false for none
     * @return list<array{name: string, excerpt: string, score: int}>
     */
    public function search(string $query, int $limit, array $extra = [], int|false|null $owner = null): array
    {
        $terms = $this->terms($query);
        if ($limit <= 0 || $terms === []) {
            return [];
        }

        $sources = $extra;
        $files = $owner === false ? [] : MemoryFile::query()->where('user_id', $owner)->whereIn('extension', [...DocumentText::EXTENSIONS, 'pdf'])->get();
        foreach ($files as $file) {
            $text = $this->fileText($file);
            if ($text !== '') {
                $sources[] = ['name' => $file->original_name, 'text' => $text];
            }
        }

        $hits = [];
        foreach ($sources as $source) {
            foreach ($this->passages($source['text']) as $passage) {
                $words = array_flip($this->terms($passage));
                $score = count(array_filter($terms, fn (string $t) => isset($words[$t])));
                if ($score > 0) {
                    $hits[] = ['name' => $source['name'], 'excerpt' => $passage, 'score' => $score];
                }
            }
        }

        usort($hits, fn (array $a, array $b) => $b['score'] <=> $a['score']);

        return array_slice($hits, 0, $limit);
    }

    private function fileText(MemoryFile $file): string
    {
        return Cache::remember('memory-text:'.$file->sha256, now()->addDay(), function () use ($file): string {
            $disk = Storage::disk('local');
            if ($file->extension === 'pdf') {
                // Read by the Next.js server at upload and kept beside the file.
                return $disk->exists($file->textPath()) ? (string) $disk->get($file->textPath()) : '';
            }
            if (! $disk->exists($file->stored_path)) {
                return '';
            }

            return $this->documents->extract($disk->path($file->stored_path), $file->extension) ?? '';
        });
    }

    /** @return list<string> */
    private function passages(string $text): array
    {
        $out = [];
        $current = '';
        foreach (preg_split("/\n+/u", $text) ?: [] as $line) {
            $line = trim($line);
            if ($line === '') {
                continue;
            }
            if ($current !== '' && mb_strlen($current) + mb_strlen($line) > self::PASSAGE_CHARS) {
                $out[] = $current;
                $current = '';
            }
            $current = $current === '' ? mb_substr($line, 0, self::PASSAGE_CHARS * 2) : "$current\n$line";
        }
        if ($current !== '') {
            $out[] = $current;
        }

        return $out;
    }

    /** @return list<string> distinct words of three letters or more, letter forms folded */
    private function terms(string $text): array
    {
        $words = preg_split('/[^\p{L}\p{N}]+/u', AgentCatalogService::normalize($text)) ?: [];
        $words = array_map(fn (string $w) => preg_replace('/^(وال|بال|فال|كال|ال)(?=\p{L}{3})/u', '', $w) ?? $w, $words);

        return array_values(array_unique(array_filter($words, fn (string $w) => mb_strlen($w) >= 3)));
    }
}
