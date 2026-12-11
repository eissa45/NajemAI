<?php

namespace App\Services\Docs;

use App\Services\Tools\ToolInputError;

/**
 * Document content is the editor's JSON (ProseMirror/Tiptap: doc → nodes with type, content,
 * text, attrs). This turns it into plain text for search and agents, builds it from simple
 * Markdown (what agents, transcripts and automations write), and checks it is well formed and
 * limited to the node types the editor knows, so stored content can never carry script.
 */
final class RichText
{
    private const BLOCKS = ['doc', 'paragraph', 'heading', 'bulletList', 'orderedList', 'listItem', 'taskList', 'taskItem', 'blockquote', 'codeBlock', 'horizontalRule', 'hardBreak', 'table', 'tableRow', 'tableHeader', 'tableCell', 'text'];

    private const MARKS = ['bold', 'italic', 'strike', 'underline', 'code', 'link', 'highlight'];

    public const MAX_BYTES = 2_000_000;

    /** Plain text, one block per line; tasks as [ ] / [x], table cells separated by " | ". */
    public static function toText(array $doc): string
    {
        $lines = [];
        self::walk($doc, $lines);

        return trim(implode("\n", array_map('rtrim', $lines)));
    }

    private static function walk(array $node, array &$lines, string $prefix = ''): void
    {
        $type = $node['type'] ?? '';
        $children = $node['content'] ?? [];
        switch ($type) {
            case 'paragraph':
            case 'heading':
            case 'codeBlock':
                $lines[] = $prefix.self::inline($children);
                break;
            case 'taskItem':
                $checked = ($node['attrs']['checked'] ?? false) ? '[x] ' : '[ ] ';
                foreach ($children as $i => $child) {
                    $sub = [];
                    self::walk($child, $sub);
                    foreach ($sub as $j => $line) {
                        $lines[] = ($i === 0 && $j === 0 ? $prefix.$checked : $prefix.'    ').$line;
                    }
                }
                break;
            case 'listItem':
                foreach ($children as $i => $child) {
                    $sub = [];
                    self::walk($child, $sub);
                    foreach ($sub as $j => $line) {
                        $lines[] = ($i === 0 && $j === 0 ? $prefix.'- ' : $prefix.'  ').$line;
                    }
                }
                break;
            case 'tableRow':
                $cells = array_map(fn ($cell) => self::toText(['type' => 'doc', 'content' => $cell['content'] ?? []]), $children);
                $lines[] = '| '.implode(' | ', array_map(fn ($c) => str_replace("\n", ' ', $c), $cells)).' |';
                break;
            case 'horizontalRule':
                $lines[] = '---';
                break;
            default:
                foreach ($children as $child) {
                    if (is_array($child)) {
                        self::walk($child, $lines, $prefix);
                    }
                }
        }
    }

    private static function inline(array $nodes): string
    {
        $out = '';
        foreach ($nodes as $node) {
            $out .= match ($node['type'] ?? '') {
                'text' => (string) ($node['text'] ?? ''),
                'hardBreak' => "\n",
                default => self::inline($node['content'] ?? []),
            };
        }

        return $out;
    }

    /** Builds editor JSON from simple Markdown: #, -, 1., - [ ], > and | tables. */
    public static function fromMarkdown(string $markdown): array
    {
        $blocks = [];
        $lines = preg_split('/\r?\n/', $markdown) ?: [];
        $count = count($lines);
        for ($i = 0; $i < $count; $i++) {
            $line = rtrim($lines[$i]);
            if (trim($line) === '') {
                continue;
            }
            if (preg_match('/^(#{1,3})\s+(.*)$/u', $line, $m)) {
                $blocks[] = ['type' => 'heading', 'attrs' => ['level' => strlen($m[1])], 'content' => self::textNodes($m[2])];
            } elseif (preg_match('/^\s*[-*]\s+\[( |x|X)\]\s+(.*)$/u', $line)) {
                $items = [];
                while ($i < $count && preg_match('/^\s*[-*]\s+\[( |x|X)\]\s+(.*)$/u', $lines[$i], $m)) {
                    $items[] = ['type' => 'taskItem', 'attrs' => ['checked' => strtolower($m[1]) === 'x'], 'content' => [['type' => 'paragraph', 'content' => self::textNodes($m[2])]]];
                    $i++;
                }
                $i--;
                $blocks[] = ['type' => 'taskList', 'content' => $items];
            } elseif (preg_match('/^\s*([-*]|\d+[.)])\s+(.*)$/u', $line, $first)) {
                $ordered = ! in_array($first[1], ['-', '*'], true);
                $items = [];
                while ($i < $count && preg_match('/^\s*([-*]|\d+[.)])\s+(.*)$/u', $lines[$i], $m) && ! preg_match('/^\s*[-*]\s+\[( |x|X)\]/u', $lines[$i])) {
                    $items[] = ['type' => 'listItem', 'content' => [['type' => 'paragraph', 'content' => self::textNodes($m[2])]]];
                    $i++;
                }
                $i--;
                $blocks[] = ['type' => $ordered ? 'orderedList' : 'bulletList', 'content' => $items];
            } elseif (str_starts_with(ltrim($line), '|')) {
                $rows = [];
                while ($i < $count && str_starts_with(ltrim($lines[$i]), '|')) {
                    $cells = array_map('trim', explode('|', trim(trim($lines[$i]), '|')));
                    if (! preg_match('/^[\s|:\-]+$/', $lines[$i])) {
                        $cellType = $rows === [] ? 'tableHeader' : 'tableCell';
                        $rows[] = ['type' => 'tableRow', 'content' => array_map(fn ($c) => ['type' => $cellType, 'content' => [['type' => 'paragraph', 'content' => self::textNodes($c)]]], $cells)];
                    }
                    $i++;
                }
                $i--;
                $blocks[] = ['type' => 'table', 'content' => $rows];
            } elseif (preg_match('/^>\s?(.*)$/u', $line, $m)) {
                $blocks[] = ['type' => 'blockquote', 'content' => [['type' => 'paragraph', 'content' => self::textNodes($m[1])]]];
            } else {
                $blocks[] = ['type' => 'paragraph', 'content' => self::textNodes($line)];
            }
        }

        return ['type' => 'doc', 'content' => $blocks ?: [['type' => 'paragraph']]];
    }

    /** Text with **bold** kept as a mark; an empty string makes no node (the editor rejects empty text). */
    private static function textNodes(string $text): array
    {
        $nodes = [];
        foreach (preg_split('/(\*\*[^*]+\*\*)/u', $text, -1, PREG_SPLIT_DELIM_CAPTURE | PREG_SPLIT_NO_EMPTY) ?: [] as $part) {
            if (preg_match('/^\*\*([^*]+)\*\*$/u', $part, $m)) {
                $nodes[] = ['type' => 'text', 'text' => $m[1], 'marks' => [['type' => 'bold']]];
            } elseif ($part !== '') {
                $nodes[] = ['type' => 'text', 'text' => $part];
            }
        }

        return $nodes;
    }

    /** Throws when content is not editor JSON of known nodes, or links use a script scheme. */
    public static function validate(mixed $doc): array
    {
        if (! is_array($doc) || ($doc['type'] ?? null) !== 'doc') {
            throw new ToolInputError('content must be an editor document');
        }
        if (strlen((string) json_encode($doc)) > self::MAX_BYTES) {
            throw new ToolInputError('the document is too large');
        }
        self::check($doc, 0);

        return $doc;
    }

    private static function check(array $node, int $depth): void
    {
        if ($depth > 40 || ! in_array($node['type'] ?? '', self::BLOCKS, true)) {
            throw new ToolInputError('unsupported content');
        }
        foreach ($node['marks'] ?? [] as $mark) {
            if (! in_array($mark['type'] ?? '', self::MARKS, true)) {
                throw new ToolInputError('unsupported formatting');
            }
            $href = (string) ($mark['attrs']['href'] ?? '');
            if ($href !== '' && ! preg_match('#^(https?://|mailto:|/)#i', $href)) {
                throw new ToolInputError('links must be web, mail or Najem links');
            }
        }
        foreach ($node['content'] ?? [] as $child) {
            if (! is_array($child)) {
                throw new ToolInputError('unsupported content');
            }
            self::check($child, $depth + 1);
        }
    }

    /** UUIDs of Najem documents the content links to (/docs/<uuid>). @return list<string> */
    public static function docRefs(array $doc): array
    {
        preg_match_all('#/docs/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})#i', (string) json_encode($doc, JSON_UNESCAPED_SLASHES), $m);

        return array_values(array_unique(array_map('strtolower', $m[1])));
    }
}
