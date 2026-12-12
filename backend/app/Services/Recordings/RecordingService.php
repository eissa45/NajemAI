<?php

namespace App\Services\Recordings;

use App\Models\Recording;
use App\Models\ToolJob;
use App\Services\Engines\Engines;
use App\Services\Engines\ToolJobs;
use App\Services\Tools\Registry\ToolRefusal;
use App\Services\Workspace\Workspace;
use App\Services\Workspace\WorkspaceEvents;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;

/**
 * Recordings arrive in chunks (the browser's MediaRecorder sends pieces as it records, so a long
 * recording never needs one huge upload). Chunks must come in order; the file is complete when
 * the browser says so. Then, if asked, it is transcribed on Najem's own engine.
 */
final class RecordingService
{
    public function __construct(private readonly ToolJobs $jobs, private readonly Engines $engines) {}

    public function find(Workspace $ws, string $uuid): Recording
    {
        $query = Recording::query()->where('workspace_id', $ws->id)->where('uuid', $uuid);
        // Members see their own recordings and those shared to the workspace by the owner (all, here).
        return $query->first() ?? throw new ToolRefusal('not_found', 'التسجيل غير موجود.');
    }

    public function start(Workspace $ws, array $data): Recording
    {
        $ws->authorize('recordings.write');
        $mime = strtolower(explode(';', (string) ($data['mime'] ?? 'video/webm'))[0]);
        if (! in_array($mime, config('najem_engines.recordings.mimes'), true)) {
            throw new ToolRefusal('bad_input', 'صيغة التسجيل غير مدعومة.');
        }
        $uuid = (string) Str::uuid();
        $ext = match (true) {
            str_contains($mime, 'mp4') => 'mp4', str_contains($mime, 'ogg') => 'ogg', str_contains($mime, 'mpeg') => 'mp3',
            str_contains($mime, 'wav') => 'wav', str_contains($mime, 'quicktime') => 'mov', default => 'webm',
        };

        return Recording::query()->create([
            'uuid' => $uuid, 'workspace_id' => $ws->id, 'user_id' => $ws->user->id,
            'title' => mb_substr(trim((string) ($data['title'] ?? '')) ?: 'تسجيل '.now()->setTimezone('Asia/Dubai')->format('Y-m-d H:i'), 0, 200),
            'kind' => in_array($data['kind'] ?? null, Recording::KINDS, true) ? $data['kind'] : 'screen',
            'status' => 'uploading', 'path' => "workspace/{$ws->id}/recordings/$uuid.$ext", 'mime' => $mime,
            'transcribe' => (bool) ($data['transcribe'] ?? false),
            'language' => in_array($data['language'] ?? null, ['ar', 'en', 'auto'], true) ? $data['language'] : 'auto',
        ]);
    }

    public function chunk(Workspace $ws, Recording $recording, int $index, string $bytes): Recording
    {
        $this->owns($ws, $recording);
        if ($recording->status !== 'uploading') {
            throw new ToolRefusal('bad_input', 'اكتمل رفع هذا التسجيل.');
        }
        $max = (int) config('najem_engines.recordings.max_mb') * 1024 * 1024;

        return DB::transaction(function () use ($recording, $index, $bytes, $max) {
            $row = Recording::query()->whereKey($recording->id)->lockForUpdate()->firstOrFail();
            if ($index < $row->chunks) {
                return $row; // the same piece sent again: already saved
            }
            if ($index !== $row->chunks) {
                throw new ToolRefusal('bad_input', 'وصل جزء من التسجيل بغير ترتيبه.');
            }
            if ($row->size + strlen($bytes) > $max) {
                throw new ToolRefusal('too_large', 'تجاوز التسجيل الحد الأقصى للحجم.');
            }
            $disk = Storage::disk('local');
            $full = $disk->path($row->path);
            @mkdir(dirname($full), 0770, true);
            file_put_contents($full, $bytes, FILE_APPEND | LOCK_EX);
            $row->update(['chunks' => $row->chunks + 1, 'size' => $row->size + strlen($bytes)]);

            return $row;
        });
    }

    public function complete(Workspace $ws, Recording $recording, ?int $duration): array
    {
        $this->owns($ws, $recording);
        if ($recording->status === 'uploading') {
            if ($recording->size === 0) {
                throw new ToolRefusal('bad_input', 'التسجيل فارغ.');
            }
            $recording->update(['status' => 'ready', 'duration_seconds' => $duration ? max(1, min(86400, $duration)) : null]);
            WorkspaceEvents::fire($ws, 'recording.completed', ['recording_id' => $recording->id]);
        }
        $job = $recording->transcribe ? $this->transcribe($ws, $recording) : null;

        return ['recording' => $recording->refresh(), 'job' => $job];
    }

    /** Queues a transcript on Najem's engine; refused (never faked) when the engine is not set up. */
    public function transcribe(Workspace $ws, Recording $recording, ?string $language = null): ToolJob
    {
        $ws->authorize('speech.use');
        if (! $this->engines->available('transcription')) {
            throw new ToolRefusal('engine_not_ready', 'محرك التفريغ غير مُعدّ على الخادم بعد.');
        }
        if ($recording->status === 'uploading') {
            throw new ToolRefusal('bad_input', 'لم يكتمل رفع التسجيل.');
        }
        $max = (int) config('najem_engines.transcribe.max_minutes');
        if ($recording->duration_seconds && $recording->duration_seconds > $max * 60) {
            throw new ToolRefusal('too_long', "أطول تسجيل يُفرّغ $max دقيقة.");
        }
        if ($language && in_array($language, ['ar', 'en', 'auto'], true)) {
            $recording->update(['language' => $language]);
        }

        return $this->jobs->submit($ws, 'transcribe', ['recording_id' => $recording->id], 'recording:'.$recording->id.':'.$recording->updated_at?->timestamp, 'recording', $recording->id);
    }

    private function owns(Workspace $ws, Recording $recording): void
    {
        if ((int) $recording->workspace_id !== $ws->id || ((int) $recording->user_id !== $ws->user->id && $recording->status === 'uploading')) {
            throw new ToolRefusal('not_permitted', 'هذا التسجيل لغيرك.');
        }
    }
}
