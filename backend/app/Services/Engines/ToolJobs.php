<?php

namespace App\Services\Engines;

use App\Jobs\RunToolJob;
use App\Models\ToolJob;
use App\Services\Tools\Registry\ToolRefusal;
use App\Services\Workspace\Workspace;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Str;

/**
 * Background work for the tools (transcription, speech). Stored in tool_jobs, so it survives a
 * restart; one job per idempotency key; limited attempts; cancellable; run by the queue worker.
 */
class ToolJobs
{
    public const KINDS = ['transcribe', 'speak'];

    public function submit(Workspace $ws, string $kind, array $input, string $key, ?string $subjectType = null, ?int $subjectId = null): ToolJob
    {
        if (! in_array($kind, self::KINDS, true)) {
            throw new ToolRefusal('bad_input', 'نوع المهمة غير معروف.');
        }
        $key = mb_substr($key, 0, 80);
        $existing = ToolJob::query()->where('workspace_id', $ws->id)->where('kind', $kind)->where('idempotency_key', $key)->first();
        if ($existing) {
            return $existing;
        }
        try {
            $job = ToolJob::query()->create([
                'uuid' => (string) Str::uuid(), 'workspace_id' => $ws->id, 'user_id' => $ws->user->id, 'kind' => $kind,
                'status' => ToolJob::QUEUED, 'progress' => 0, 'idempotency_key' => $key, 'input' => $input,
                'max_attempts' => (int) config('najem_tools.jobs.max_attempts', 3),
                'subject_type' => $subjectType, 'subject_id' => $subjectId, 'available_at' => now(),
            ]);
        } catch (UniqueConstraintViolationException) {
            return ToolJob::query()->where('workspace_id', $ws->id)->where('kind', $kind)->where('idempotency_key', $key)->firstOrFail();
        }
        RunToolJob::dispatch($job->id);

        return $job;
    }

    public function find(Workspace $ws, string $uuid): ToolJob
    {
        return ToolJob::query()->where('workspace_id', $ws->id)->where('uuid', $uuid)->first()
            ?? throw new ToolRefusal('not_found', 'المهمة غير موجودة.');
    }

    public function cancel(ToolJob $job): ToolJob
    {
        if ($job->status === ToolJob::QUEUED) {
            $job->update(['status' => ToolJob::CANCELLED, 'finished_at' => now()]);
        } elseif ($job->status === ToolJob::RUNNING) {
            $job->update(['cancel_requested' => true]);
        }

        return $job->refresh();
    }

    public function row(ToolJob $job): array
    {
        $out = $job->output ?? [];
        unset($out['path']);

        return ['id' => $job->uuid, 'kind' => $job->kind, 'status' => $job->status, 'progress' => (float) $job->progress, 'attempts' => $job->attempts,
            'error' => $job->error_code, 'output' => $out, 'created_at' => $job->created_at, 'finished_at' => $job->finished_at];
    }
}
