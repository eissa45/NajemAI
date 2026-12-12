<?php

namespace App\Services\Outputs;

use App\Services\Engines\Engines;
use App\Services\Tools\Registry\ToolRefusal;
use Illuminate\Support\Facades\Storage;

/**
 * An automation result as a file people open where they work: Word for contracts and minutes,
 * Excel for invoices and tasks, PowerPoint for media, a PDF report for the rest. Built on Najem's
 * own server by engines/export.py (free libraries), in Najem's light identity, and kept so the
 * same result is built once per format.
 */
final class OutputFiles
{
    public const FORMATS = [
        'pdf' => ['mime' => 'application/pdf', 'ar' => 'تقرير PDF', 'en' => 'PDF report'],
        'docx' => ['mime' => 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'ar' => 'مستند Word', 'en' => 'Word document'],
        'pptx' => ['mime' => 'application/vnd.openxmlformats-officedocument.presentationml.presentation', 'ar' => 'عرض PowerPoint', 'en' => 'PowerPoint deck'],
        'xlsx' => ['mime' => 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'ar' => 'جدول Excel', 'en' => 'Excel sheet'],
    ];

    // The format each shelf is delivered in.
    private const BY_KIND = [
        'contracts' => 'docx',
        'invoices' => 'xlsx',
        'minutes' => 'docx',
        'reports' => 'pdf',
        'tasks' => 'xlsx',
        'media' => 'pptx',
        'other' => 'pdf',
    ];

    // Raised when export.py changes how files look, so kept files are built again.
    private const VERSION = 1;

    public function __construct(private readonly Engines $engines) {}

    public static function formatFor(string $kind): string
    {
        return self::BY_KIND[$kind] ?? 'pdf';
    }

    public function available(): bool
    {
        return $this->engines->available('export');
    }

    /**
     * @param  array{title: string, subtitle?: string, markdown: string, date?: string}  $doc
     * @return array{path: string, name: string, mime: string, bytes: int}
     */
    public function make(array $doc, string $format, int $workspaceId): array
    {
        if (! isset(self::FORMATS[$format])) {
            throw new ToolRefusal('bad_input', 'صيغة الملف غير مدعومة.');
        }
        if (! $this->available()) {
            throw new ToolRefusal('engine_not_ready', 'إنشاء الملفات غير مُعدّ على الخادم بعد.');
        }
        $doc = [
            'title' => mb_substr(trim($doc['title']) ?: 'نتيجة الأتمتة', 0, 160),
            'subtitle' => mb_substr((string) ($doc['subtitle'] ?? ''), 0, 200),
            'markdown' => mb_substr($doc['markdown'], 0, 200_000),
            'date' => (string) ($doc['date'] ?? ''),
        ];
        $disk = Storage::disk('local');
        $hash = sha1(self::VERSION.'|'.$format.'|'.json_encode($doc, JSON_UNESCAPED_UNICODE));
        $path = "workspace/$workspaceId/outputs/$hash.$format";
        if (! $disk->exists($path)) {
            $input = "workspace/$workspaceId/outputs/$hash.json";
            $disk->put($input, json_encode($doc, JSON_UNESCAPED_UNICODE));
            $dir = (string) $this->engines->dir();
            $result = $this->engines->run('export.py', [
                '--input', $disk->path($input), '--format', $format, '--output', $disk->path($path), '--assets', "$dir/assets",
            ], (int) config('najem_engines.export.timeout_seconds', 120), null, null, $this->engines->exportPython());
            $disk->delete($input);
            if (! $result['ok'] || ! $disk->exists($path)) {
                $disk->delete($path);
                throw new ToolRefusal('engine_error', 'تعذّر إنشاء الملف الآن. حاول مرة أخرى بعد قليل.');
            }
        }

        return [
            'path' => $disk->path($path),
            'name' => self::fileName($doc['title'], $format),
            'mime' => self::FORMATS[$format]['mime'],
            'bytes' => (int) $disk->size($path),
        ];
    }

    public static function fileName(string $title, string $format): string
    {
        $base = trim(preg_replace('/[\\\\\/:*?"<>|\x00-\x1F]+/u', ' ', $title) ?? '');

        return (mb_substr($base, 0, 80) ?: 'najem-output').'.'.$format;
    }
}
