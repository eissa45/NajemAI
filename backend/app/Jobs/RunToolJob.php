<?php

namespace App\Jobs;

use App\Models\Doc;
use App\Models\Recording;
use App\Models\ToolJob;
use App\Models\Transcript;
use App\Services\Engines\Engines;
use App\Services\Workspace\Links;
use App\Services\Workspace\Workspace;
use App\Services\Workspace\WorkspaceEvents;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Storage;
use RuntimeException;
use Throwable;

/**
 * Runs one tool job on a local engine. The job's row is the source of truth: a queue message for
 * a job that is already finished, cancelled or running elsewhere does nothing, so a repeated
 * delivery never repeats the work. Failures retry until max_attempts, then the job fails with a
 * code the screen explains. Never falls back to a paid service.
 */
class RunToolJob implements ShouldQueue
{
    use Dispatchable, InteractsWithQueue, Queueable;

    // Attempts are counted on the row, not by the queue.
    public int $tries = 20;

    public int $timeout = 7500;

    public function __construct(public readonly int $jobId)
    {
        // Long engine work can have its own worker (see the deploy notes); the default queue otherwise.
        $this->onQueue((string) config('najem_engines.queue', 'default'));
    }

    public function handle(Engines $engines): void
    {
        $job = DB::transaction(function () {
            $job = ToolJob::query()->whereKey($this->jobId)->lockForUpdate()->first();
            if ($job === null || $job->status !== ToolJob::QUEUED) {
                return null;
            }
            if ($job->available_at && $job->available_at->isFuture()) {
                return (int) ceil(now()->diffInSeconds($job->available_at)) + 1; // delivered early: wait
            }
            $limit = (int) config($job->kind === 'transcribe' ? 'najem_engines.transcribe.concurrent' : 'najem_engines.speech.concurrent', 1);
            if (ToolJob::query()->where('kind', $job->kind)->where('status', ToolJob::RUNNING)->count() >= $limit) {
                return false;
            }
            $job->update(['status' => ToolJob::RUNNING, 'attempts' => $job->attempts + 1, 'started_at' => now(), 'error_code' => null]);

            return $job;
        });
        if ($job === false || is_int($job)) {
            $this->release($job === false ? 30 : $job); // the engine is busy, or the retry is not due yet

            return;
        }
        if ($job === null) {
            return;
        }

        try {
            $engine = $job->kind === 'transcribe' ? 'transcription' : 'speech';
            if (! $engines->available($engine)) {
                throw new JobFailure('engine_not_ready', retry: false);
            }
            $output = match ($job->kind) {
                'transcribe' => $this->transcribe($engines, $job),
                'speak' => $this->speak($engines, $job),
            };
            $job->update(['status' => ToolJob::COMPLETED, 'progress' => 1, 'output' => $output, 'finished_at' => now()]);
            $this->after($job->refresh());
        } catch (Throwable $e) {
            $code = $e instanceof JobFailure ? $e->getMessage() : 'engine_error';
            $retry = ! ($e instanceof JobFailure) || $e->retry;
            if (! ($e instanceof JobFailure)) {
                Log::warning('tool_job.failed', ['job' => $job->id, 'kind' => $job->kind, 'error' => mb_substr($e->getMessage(), 0, 300)]);
            }
            $job->refresh();
            if ($code === 'cancelled' || $job->cancel_requested) {
                $job->update(['status' => ToolJob::CANCELLED, 'error_code' => 'cancelled', 'finished_at' => now()]);
            } elseif ($retry && $job->attempts < $job->max_attempts) {
                $delay = (int) config('najem_tools.jobs.retry_after_seconds', 120) * $job->attempts;
                $job->update(['status' => ToolJob::QUEUED, 'error_code' => $code, 'available_at' => now()->addSeconds($delay)]);
                self::dispatch($job->id)->delay($delay);
            } else {
                $job->update(['status' => ToolJob::FAILED, 'error_code' => $code, 'finished_at' => now()]);
                $this->subjectFailed($job);
            }
        }
    }

    private function transcribe(Engines $engines, ToolJob $job): array
    {
        $recording = Recording::query()->whereKey($job->input['recording_id'] ?? 0)->where('workspace_id', $job->workspace_id)->first();
        if ($recording === null || ! $recording->path || ! Storage::disk('local')->exists($recording->path)) {
            throw new JobFailure('source_missing', retry: false);
        }
        $recording->update(['status' => 'processing']);
        $out = Storage::disk('local')->path("tmp/jobs/{$job->uuid}.json");
        @mkdir(dirname($out), 0770, true);
        $max = (int) config('najem_engines.transcribe.max_minutes') * 60;
        $result = $engines->run('transcribe.py', [
            '--input', Storage::disk('local')->path($recording->path), '--output', $out,
            '--model', (string) config('najem_engines.transcribe.model'), '--models-dir', $engines->dir().'/models',
            '--language', in_array($recording->language, ['ar', 'en'], true) ? $recording->language : 'auto',
            '--max-seconds', (string) $max,
        ], (int) config('najem_engines.transcribe.timeout_seconds'), $this->progress($job), $this->cancelled($job));
        if (! $result['ok']) {
            throw new JobFailure($result['error'] === 'cancelled' ? 'cancelled' : (str_contains($result['error'], 'too_long') ? 'too_long' : 'engine_error'),
                retry: ! in_array($result['exit'], [3], true) && $result['error'] !== 'cancelled');
        }
        $data = json_decode((string) file_get_contents($out), true);
        @unlink($out);
        if (! is_array($data) || ! isset($data['segments'])) {
            throw new RuntimeException('transcript output unreadable');
        }
        $transcript = Transcript::query()->updateOrCreate(['recording_id' => $recording->id], [
            'workspace_id' => $recording->workspace_id, 'language' => $data['language'] ?? null, 'text' => (string) $data['text'],
            'segments' => $data['segments'], 'duration' => $data['duration'] ?? null, 'engine' => 'faster-whisper',
            'model' => $data['model'] ?? null, 'seconds' => (int) ($data['seconds'] ?? 0),
        ]);
        $recording->update(['status' => 'ready', 'duration_seconds' => $recording->duration_seconds ?? (int) round($data['duration'] ?? 0)]);

        return ['transcript_id' => $transcript->id, 'recording' => $recording->uuid, 'language' => $transcript->language, 'duration' => (float) $transcript->duration,
            'characters' => mb_strlen($transcript->text), 'seconds' => $transcript->seconds, 'text_preview' => mb_substr($transcript->text, 0, 400)];
    }

    private function speak(Engines $engines, ToolJob $job): array
    {
        $voices = config('najem_engines.speech.voices');
        $voice = $voices[$job->input['voice'] ?? 'ar'] ?? null;
        $text = (string) ($job->input['text'] ?? '');
        if ($voice === null || trim($text) === '') {
            throw new JobFailure('bad_input', retry: false);
        }
        $disk = Storage::disk('local');
        $textPath = "tmp/jobs/{$job->uuid}.txt";
        $disk->put($textPath, $text);
        $path = "workspace/{$job->workspace_id}/audio/{$job->uuid}.wav";
        @mkdir(dirname($disk->path($path)), 0770, true);
        $rate = (string) max(0.5, min(2.0, (float) ($job->input['rate'] ?? 1)));
        if (($voice['engine'] ?? 'piper') === 'silma') {
            $ref = $engines->silmaReference();
            $result = $engines->run('speak_silma.py', [
                '--text-file', $disk->path($textPath), '--output', $disk->path($path), '--rate', $rate,
                '--ref-audio', (string) $ref['audio'], '--ref-text', (string) $ref['text'],
            ], (int) config('najem_engines.speech.silma.timeout_seconds'), $this->progress($job), $this->cancelled($job), $engines->silmaPython());
        } else {
            $result = $engines->run('speak.py', [
                '--text-file', $disk->path($textPath), '--voice', $engines->dir().'/voices/'.$voice['file'],
                '--output', $disk->path($path), '--rate', $rate,
            ], (int) config('najem_engines.speech.timeout_seconds'), $this->progress($job), $this->cancelled($job));
        }
        $disk->delete($textPath);
        if (! $result['ok'] || ! $disk->exists($path)) {
            throw new JobFailure($result['error'] === 'cancelled' ? 'cancelled' : 'engine_error', retry: $result['error'] !== 'cancelled');
        }
        $size = $disk->size($path);
        // Duration from the WAV header (Piper writes 22,050 Hz, SILMA 24,000 Hz; both 16-bit mono).
        $header = (string) file_get_contents($disk->path($path), false, null, 0, 44);
        $byteRate = strlen($header) === 44 ? (unpack('V', substr($header, 28, 4))[1] ?? 0) : 0;

        return ['path' => $path, 'mime' => 'audio/wav', 'size' => $size, 'voice' => $job->input['voice'] ?? 'ar',
            'duration' => $byteRate > 0 ? round(max(0, $size - 44) / $byteRate, 1) : null, 'title' => $job->input['title'] ?? null];
    }

    private function after(ToolJob $job): void
    {
        $ws = Workspace::ofId($job->user_id);
        if ($ws === null || $ws->id !== (int) $job->workspace_id) {
            return;
        }
        if ($job->kind === 'transcribe') {
            $command = (bool) ($job->input['command'] ?? false);
            WorkspaceEvents::fire($ws, 'transcript.completed', ['recording_id' => (int) $job->input['recording_id'], 'transcript_id' => $job->output['transcript_id'], 'command' => $command]);
            if ($command) {
                WorkspaceEvents::fire($ws, 'voice.command', ['text' => (string) \App\Models\Transcript::query()->whereKey($job->output['transcript_id'])->value('text'), 'job' => $job->uuid]);

                return; // the reply is the notification; no "transcript ready" notice
            }
        }
        if ($job->kind === 'speak' && ($job->subject_type === 'doc') && $job->subject_id && Doc::query()->whereKey($job->subject_id)->exists()) {
            Links::link($ws, 'doc', $job->subject_id, 'audio', $job->id);
        }
        app(\App\Services\Notifications\Notifier::class)->notify($job->workspace_id, $job->user_id, 'job.completed',
            $job->kind === 'transcribe' ? 'اكتمل التفريغ' : 'اكتمل الملف الصوتي', null,
            $job->kind === 'transcribe' ? '/recordings/'.$job->output['recording'] : '/voice?job='.$job->uuid, dedupe: 'job:'.$job->uuid);
    }

    private function subjectFailed(ToolJob $job): void
    {
        if ($job->kind === 'transcribe') {
            Recording::query()->whereKey($job->input['recording_id'] ?? 0)->where('status', 'processing')->update(['status' => 'ready']);
        }
        app(\App\Services\Notifications\Notifier::class)->notify($job->workspace_id, $job->user_id, 'job.failed',
            $job->kind === 'transcribe' ? 'تعذّر التفريغ' : 'تعذّر إنشاء الصوت', null, null, dedupe: 'job-failed:'.$job->uuid);
    }

    private function progress(ToolJob $job): callable
    {
        $last = 0.0;

        return function (float $p) use ($job, &$last) {
            if ($p - $last >= 0.02) {
                $last = $p;
                ToolJob::query()->whereKey($job->id)->update(['progress' => min(0.99, $p)]);
            }
        };
    }

    private function cancelled(ToolJob $job): callable
    {
        $checked = 0;

        return function () use ($job, &$checked) {
            if (time() - $checked < 3) {
                return false;
            }
            $checked = time();

            return (bool) ToolJob::query()->whereKey($job->id)->value('cancel_requested');
        };
    }
}
