<?php

namespace App\Mail;

/**
 * The small markdown the agents write (headings, lists, tables, bold), as email HTML with inline
 * styles in Najem's light identity. Every piece of text is escaped first, so a result can never
 * inject markup into the message.
 */
final class MailMarkdown
{
    private const INK = '#1C1424';

    private const MIST = '#544C5E';

    private const VIOLET = '#6A2EBB';

    private const GOLD = '#C8A56A';

    private const LILAC = '#F6F3F9';

    private const LINE = '#E7E1EF';

    public static function toHtml(string $markdown, int $limit = 6000): string
    {
        $text = mb_substr(str_replace("\r\n", "\n", $markdown), 0, $limit);
        $out = [];
        $para = [];
        $list = null;
        $table = [];

        $flush = function () use (&$out, &$para, &$list, &$table) {
            if ($para) {
                $out[] = '<p style="margin:0 0 12px;font-size:15px;line-height:1.8;color:'.self::INK.'">'.self::inline(implode(' ', $para)).'</p>';
                $para = [];
            }
            if ($list) {
                $tag = $list['ordered'] ? 'ol' : 'ul';
                $items = array_map(fn ($i) => '<li style="margin:0 0 6px;font-size:15px;line-height:1.8;color:'.self::INK.'">'.self::inline($i).'</li>', $list['items']);
                $out[] = "<$tag style=\"margin:0 0 14px;padding-inline-start:22px;padding-right:22px\">".implode('', $items)."</$tag>";
                $list = null;
            }
            if ($table) {
                $rows = array_values(array_filter($table, fn ($r) => ! preg_match('/^\|?\s*:?-{2,}/', $r)));
                $html = '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin:4px 0 16px;font-size:14px">';
                foreach ($rows as $n => $row) {
                    $cells = array_map('trim', explode('|', trim($row, " |")));
                    $html .= '<tr>';
                    foreach ($cells as $cell) {
                        $html .= $n === 0
                            ? '<th style="background:'.self::VIOLET.';color:#ffffff;font-weight:600;padding:8px 10px;text-align:start">'.self::inline($cell).'</th>'
                            : '<td style="padding:8px 10px;border-bottom:1px solid '.self::LINE.';color:'.self::INK.';'.($n % 2 === 0 ? 'background:'.self::LILAC : '').'">'.self::inline($cell).'</td>';
                    }
                    $html .= '</tr>';
                }
                $out[] = $html.'</table>';
                $table = [];
            }
        };

        foreach (explode("\n", $text) as $raw) {
            $line = trim($raw);
            if ($line === '') {
                $flush();

                continue;
            }
            if (str_starts_with($line, '|')) {
                if ($para || $list) {
                    $flush();
                }
                $table[] = $line;

                continue;
            }
            if ($table) {
                $flush();
            }
            if (preg_match('/^(#{1,6})\s+(.+)$/u', $line, $m)) {
                $flush();
                $size = strlen($m[1]) <= 2 ? 18 : 16;
                $color = strlen($m[1]) <= 2 ? self::VIOLET : self::INK;
                $out[] = "<h3 style=\"margin:20px 0 8px;font-size:{$size}px;line-height:1.5;color:$color;font-weight:700\">".self::inline($m[2]).'</h3>';

                continue;
            }
            if (preg_match('/^(-{3,}|\*{3,})$/', $line)) {
                $flush();
                $out[] = '<hr style="border:0;border-top:1px solid '.self::GOLD.';margin:18px 0">';

                continue;
            }
            if (preg_match('/^([-*•]|\d+[.)])\s+(.+)$/u', $line, $m)) {
                $ordered = ctype_digit($m[1][0]);
                if ($para) {
                    $out[] = '<p style="margin:0 0 12px;font-size:15px;line-height:1.8;color:'.self::INK.'">'.self::inline(implode(' ', $para)).'</p>';
                    $para = [];
                }
                if ($list && $list['ordered'] !== $ordered) {
                    $flush();
                }
                $list ??= ['ordered' => $ordered, 'items' => []];
                $list['items'][] = $m[2];

                continue;
            }
            if ($list) {
                $flush();
            }
            $para[] = ltrim($line, '> ');
        }
        $flush();
        if (mb_strlen($markdown) > $limit) {
            $out[] = '<p style="margin:0;font-size:14px;color:'.self::MIST.'">…</p>';
        }

        return implode("\n", $out);
    }

    public static function inline(string $text): string
    {
        $html = htmlspecialchars($text, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
        $html = preg_replace('/\[([^\]]+)\]\([^)]+\)/u', '$1', $html) ?? $html;
        $html = preg_replace('/\*\*(.+?)\*\*|__(.+?)__/u', '<strong>$1$2</strong>', $html) ?? $html;
        $html = preg_replace('/(?<![*\w])\*(?!\s)(.+?)(?<!\s)\*(?!\*)/u', '<em>$1</em>', $html) ?? $html;

        return str_replace('`', '', $html);
    }

    /** Plain text for the text part of the message. */
    public static function toText(string $markdown, int $limit = 6000): string
    {
        $text = mb_substr($markdown, 0, $limit);
        $text = preg_replace(['/^\s{0,3}#{1,6}\s+/mu', '/\*\*(.+?)\*\*/u', '/__(.+?)__/u', '/^\|?\s*:?-{2,}.*$/mu'], ['', '$1', '$1', ''], $text) ?? $text;

        return trim($text);
    }
}
