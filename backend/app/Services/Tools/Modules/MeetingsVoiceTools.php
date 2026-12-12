<?php

namespace App\Services\Tools\Modules;

use App\Http\Controllers\Api\V1\VoiceController;
use App\Models\Recording;
use App\Models\Transcript;
use App\Services\Docs\DocService;
use App\Services\Engines\Engines;
use App\Services\Engines\ToolJobs;
use App\Services\Recordings\RecordingService;
use App\Services\Tools\Registry\ToolContext;
use App\Services\Tools\Registry\ToolModule;
use App\Services\Tools\Registry\ToolSpec;
use Illuminate\Support\Str;

/**
 * Recordings and transcripts for the meetings assistant, and speech for the voice assistant.
 * Engines run on Najem's own server (compute); a tool whose engine is not set up says so.
 */
final class MeetingsVoiceTools implements ToolModule
{
    public function __construct(private readonly RecordingService $recordings, private readonly ToolJobs $jobs, private readonly Engines $engines, private readonly DocService $docs) {}

    public function tools(): array
    {
        $str = fn (string $d) => ['type' => 'string', 'description' => $d];

        return [
            new ToolSpec(
                'recordings_list', 'التسجيلات', 'Recordings',
                'Lists recent recordings (screen, voice, uploads) with whether they have a transcript.',
                ['type' => 'object', 'properties' => ['limit' => ['type' => 'integer']]],
                ['recordings' => 'list of {recording_id, title, kind, duration_seconds, transcribed, created_at}'],
                'recordings.read', 'code', 'code', ['meetings', 'knowledge'], 60,
                function (ToolContext $ctx, array $in) {
                    $rows = Recording::query()->where('workspace_id', $ctx->workspace->id)->where('status', '!=', 'uploading')->latest('id')->limit(max(1, min(30, (int) ($in['limit'] ?? 10))))->get();
                    $done = Transcript::query()->whereIn('recording_id', $rows->pluck('id'))->pluck('recording_id')->flip();

                    return ['recordings' => $rows->map(fn (Recording $r) => ['recording_id' => $r->uuid, 'title' => $r->title, 'kind' => $r->kind, 'duration_seconds' => $r->duration_seconds, 'transcribed' => isset($done[$r->id]), 'created_at' => $r->created_at->toIso8601String()])->all()];
                },
            ),
            new ToolSpec(
                'transcribe_recording', 'تفريغ تسجيل', 'Transcribe a recording',
                'Starts transcribing a recording on Najem\'s own speech-to-text engine. It runs in the background; the result appears on the recording page.',
                ['type' => 'object', 'properties' => ['recording_id' => $str('Recording id'), 'language' => ['type' => 'string', 'enum' => ['ar', 'en', 'auto']]], 'required' => ['recording_id']],
                ['job_id' => 'background job', 'status' => 'queued or running'],
                'speech.use', 'engine', 'compute', ['meetings', 'knowledge'], 10,
                function (ToolContext $ctx, array $in) {
                    $job = $this->recordings->transcribe($ctx->workspace, $this->recordings->find($ctx->workspace, (string) ($in['recording_id'] ?? '')), $in['language'] ?? null);

                    return ['job_id' => $job->uuid, 'status' => $job->status];
                },
                writes: true, requires: 'transcription',
            ),
            new ToolSpec(
                'transcript_read', 'قراءة التفريغ', 'Read a transcript',
                'Reads the transcript of a recording with times (mm:ss).',
                ['type' => 'object', 'properties' => ['recording_id' => $str('Recording id')], 'required' => ['recording_id']],
                ['title' => 'recording title', 'language' => 'detected language', 'text' => 'transcript with times (first 20,000 characters)'],
                'recordings.read', 'code', 'code', ['meetings', 'knowledge', 'projects'], 60,
                function (ToolContext $ctx, array $in) {
                    $r = $this->recordings->find($ctx->workspace, (string) ($in['recording_id'] ?? ''));
                    $t = Transcript::query()->where('recording_id', $r->id)->first();
                    if ($t === null) {
                        return ['error' => 'not_transcribed', 'message_ar' => 'لا يوجد تفريغ لهذا التسجيل بعد.'];
                    }
                    $text = implode("\n", array_map(fn ($s) => gmdate('i:s', (int) $s['start']).' '.$s['text'], $t->segments));

                    return ['title' => $r->title, 'language' => $t->language, 'text' => mb_substr($text, 0, 20000), 'truncated' => mb_strlen($text) > 20000];
                },
            ),
            new ToolSpec(
                'voice_speak', 'تحويل نص إلى صوت', 'Text to speech',
                'Reads text, or a document, aloud with Najem\'s own voice engine (Arabic or English voice) and saves an audio file. Runs in the background.',
                ['type' => 'object', 'properties' => [
                    'text' => $str('Text to read (or give doc_id)'), 'doc_id' => $str('Document id to read'),
                    'voice' => ['type' => 'string', 'enum' => array_keys(config('najem_engines.speech.voices'))], 'rate' => ['type' => 'number', 'description' => '0.5-2.0'],
                ], 'required' => ['voice']],
                ['job_id' => 'background job', 'url' => 'where the audio appears'],
                'voice.use', 'engine', 'compute', ['voice'], 10,
                function (ToolContext $ctx, array $in) {
                    $job = VoiceController::speak($ctx->workspace, $this->jobs, $this->engines, $this->docs, [
                        'text' => $in['text'] ?? null, 'doc' => $in['doc_id'] ?? null, 'voice' => $in['voice'] ?? 'ar', 'rate' => $in['rate'] ?? 1,
                        'idempotency_key' => 'agent-'.Str::uuid(),
                    ]);

                    return ['job_id' => $job->uuid, 'status' => $job->status, 'url' => '/voice?job='.$job->uuid];
                },
                writes: true, requires: 'speech',
            ),
        ];
    }
}
