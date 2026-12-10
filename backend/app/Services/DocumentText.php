<?php

namespace App\Services;

use ZipArchive;

/**
 * Plain text from Word, Excel and PowerPoint files (their XML inside the zip) and from
 * text files. PDFs are read by the Next.js server, which has a PDF parser; a memory file's
 * PDF text is kept beside it at upload (MemoryFile::keepText).
 */
final class DocumentText
{
    public const EXTENSIONS = ['docx', 'xlsx', 'pptx', 'txt', 'csv', 'md'];

    // Guards against zip bombs: stop reading after this much XML.
    private const MAX_XML_BYTES = 40 * 1024 * 1024;

    public function extract(string $path, string $extension): ?string
    {
        $extension = strtolower($extension);
        if (in_array($extension, ['txt', 'csv', 'md'], true)) {
            $text = @file_get_contents($path, length: 8 * 1024 * 1024);

            return $text === false ? null : $this->clean(mb_convert_encoding($text, 'UTF-8', 'UTF-8'));
        }
        if (! in_array($extension, ['docx', 'xlsx', 'pptx'], true)) {
            return null;
        }

        $zip = new ZipArchive;
        if ($zip->open($path, ZipArchive::RDONLY) !== true) {
            return null;
        }

        try {
            return $this->clean(match ($extension) {
                'docx' => $this->docx($zip),
                'xlsx' => $this->xlsx($zip),
                'pptx' => $this->pptx($zip),
            });
        } finally {
            $zip->close();
        }
    }

    private function docx(ZipArchive $zip): string
    {
        $xml = $this->entry($zip, 'word/document.xml') ?? '';
        $xml = preg_replace(['#</w:p>#', '#<w:tab/>#', '#<w:br/>#'], ["\n", "\t", "\n"], $xml) ?? $xml;

        return html_entity_decode(strip_tags($xml), ENT_QUOTES | ENT_XML1, 'UTF-8');
    }

    private function pptx(ZipArchive $zip): string
    {
        $slides = [];
        for ($i = 0; $i < $zip->numFiles; $i++) {
            $name = (string) $zip->getNameIndex($i);
            if (preg_match('#^ppt/slides/slide(\d+)\.xml$#', $name, $m)) {
                $slides[(int) $m[1]] = $name;
            }
        }
        ksort($slides);

        $out = [];
        foreach ($slides as $number => $name) {
            $xml = $this->entry($zip, $name) ?? '';
            preg_match_all('#<a:t>(.*?)</a:t>#s', $xml, $m);
            $text = html_entity_decode(implode(' ', $m[1]), ENT_QUOTES | ENT_XML1, 'UTF-8');
            $out[] = "شريحة $number: $text";
        }

        return implode("\n", $out);
    }

    private function xlsx(ZipArchive $zip): string
    {
        $shared = [];
        if ($xml = $this->entry($zip, 'xl/sharedStrings.xml')) {
            preg_match_all('#<si>(.*?)</si>#s', $xml, $items);
            foreach ($items[1] as $item) {
                preg_match_all('#<t[^>]*>(.*?)</t>#s', $item, $t);
                $shared[] = html_entity_decode(implode('', $t[1]), ENT_QUOTES | ENT_XML1, 'UTF-8');
            }
        }

        $out = [];
        for ($i = 0; $i < $zip->numFiles; $i++) {
            $name = (string) $zip->getNameIndex($i);
            if (! preg_match('#^xl/worksheets/sheet(\d+)\.xml$#', $name, $sheet)) {
                continue;
            }
            $xml = $this->entry($zip, $name) ?? '';
            $out[] = "ورقة {$sheet[1]}:";
            preg_match_all('#<row[^>]*>(.*?)</row>#s', $xml, $rows);
            foreach ($rows[1] as $row) {
                preg_match_all('#<c([^>]*)>(.*?)</c>#s', $row, $cells, PREG_SET_ORDER);
                $values = [];
                foreach ($cells as [, $attributes, $body]) {
                    if (preg_match('#<v>(.*?)</v>#s', $body, $v)) {
                        $values[] = str_contains($attributes, 't="s"') ? ($shared[(int) $v[1]] ?? '') : html_entity_decode($v[1], ENT_QUOTES | ENT_XML1, 'UTF-8');
                    } elseif (preg_match('#<t[^>]*>(.*?)</t>#s', $body, $t)) {
                        $values[] = html_entity_decode($t[1], ENT_QUOTES | ENT_XML1, 'UTF-8');
                    }
                }
                if ($values !== []) {
                    $out[] = implode(' | ', $values);
                }
            }
        }

        return implode("\n", $out);
    }

    private function entry(ZipArchive $zip, string $name): ?string
    {
        $stat = $zip->statName($name);
        if ($stat === false || $stat['size'] > self::MAX_XML_BYTES) {
            return null;
        }
        $data = $zip->getFromName($name);

        return $data === false ? null : $data;
    }

    private function clean(string $text): string
    {
        $text = preg_replace("/[ \t\x{00A0}]+/u", ' ', $text) ?? $text;
        $text = preg_replace("/\n\s*\n+/u", "\n\n", $text) ?? $text;

        return trim($text);
    }
}
