<?php

namespace App\Services\Media;

use App\Models\MediaJob;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\PendingRequest;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Storage;
use Throwable;

/**
 * Najem's side of the media service on its GPU machine, and the steps that move a job along:
 * hand queued jobs to the GPU while it has room, follow them, and copy each finished file to
 * Najem's private disk. A job counts as completed only once that copy is saved and read back.
 */
class MediaService
{
    public function configured(): bool
    {
        return filled(config('najem_media.url')) && filled(config('najem_media.token'));
    }

    /** The service's health and capabilities, cached briefly; null when it cannot be reached. */
    public function health(bool $fresh = false): ?array
    {
        if (! $this->configured()) {
            return null;
        }
        if ($fresh) {
            Cache::forget('najem-media-health');
        }

        return Cache::remember('najem-media-health', 30, function () {
            try {
                $response = $this->client()->connectTimeout(3)->timeout(5)->get('/health');
            } catch (ConnectionException) {
                return null;
            }

            return $response->ok() ? $response->json() : null;
        }) ?: null;
    }

    /** One pass over the active jobs: follow those on the GPU, then hand over queued ones. */
    public function advance(): void
    {
        if (! $this->configured()) {
            return;
        }
        foreach (MediaJob::query()->whereIn('status', [MediaJob::SUBMITTED, MediaJob::RUNNING])->orderBy('id')->get() as $job) {
            $this->follow($job);
        }

        $timeout = now()->subMinutes(config('najem_media.job_timeout_minutes'));
        MediaJob::query()->whereIn('status', MediaJob::ACTIVE)->where('created_at', '<', $timeout)
            ->update(['status' => MediaJob::FAILED, 'error_code' => 'timeout', 'finished_at' => now()]);

        $room = config('najem_media.max_in_flight') - MediaJob::query()->whereIn('status', [MediaJob::SUBMITTED, MediaJob::RUNNING])->count();
        if ($room <= 0) {
            return;
        }
        foreach (MediaJob::query()->where('status', MediaJob::QUEUED)->orderBy('id')->limit($room)->get() as $job) {
            if (! $this->submit($job)) {
                break; // the service is unreachable: try again on the next pass
            }
        }
    }

    private function submit(MediaJob $job): bool
    {
        $request = $this->client()->timeout(60)->asMultipart();
        if ($job->input_path !== null && Storage::disk('local')->exists($job->input_path)) {
            $request = $request->attach('image', Storage::disk('local')->get($job->input_path), basename($job->input_path));
        }
        try {
            $response = $request->post('/jobs', [
                'id' => $job->uuid,
                'kind' => $job->kind,
                'params' => json_encode($job->params + ['prompt' => $job->prompt], JSON_UNESCAPED_UNICODE),
            ]);
        } catch (ConnectionException) {
            return false;
        }

        if ($response->successful()) {
            $this->apply($job, $response->json());

            return true;
        }
        if ($response->status() >= 500) {
            // 503 model_not_ready, or the service is restarting: keep the job queued.
            return false;
        }
        $job->update(['status' => MediaJob::FAILED, 'error_code' => $this->code($response, 'rejected'), 'finished_at' => now()]);

        return true;
    }

    private function follow(MediaJob $job): void
    {
        try {
            $response = $this->client()->timeout(15)->get('/jobs/'.$job->uuid);
        } catch (ConnectionException) {
            return;
        }
        if ($response->status() === 404) {
            // The GPU machine lost it (replaced or wiped): send it again from the start.
            $job->update(['status' => MediaJob::QUEUED, 'submitted_at' => null, 'started_at' => null]);

            return;
        }
        if ($response->ok()) {
            $this->apply($job, $response->json());
        }
    }

    /** @param  array<string, mixed>  $remote */
    private function apply(MediaJob $job, array $remote): void
    {
        $status = $remote['status'] ?? null;
        if ($status === 'queued') {
            $job->update(['status' => MediaJob::SUBMITTED, 'submitted_at' => $job->submitted_at ?? now()]);
        } elseif ($status === 'running') {
            $job->update(['status' => MediaJob::RUNNING, 'submitted_at' => $job->submitted_at ?? now(), 'started_at' => $job->started_at ?? now()]);
        } elseif ($status === 'failed') {
            $job->update(['status' => MediaJob::FAILED, 'error_code' => substr((string) ($remote['error'] ?? 'generation_failed'), 0, 40), 'finished_at' => now()]);
            $this->forget($job);
        } elseif ($status === 'done') {
            $this->collect($job);
        }
    }

    /** Copies the result to Najem's private disk; completed only if the saved file reads back right. */
    private function collect(MediaJob $job): void
    {
        try {
            $response = $this->client()->timeout(300)->get('/jobs/'.$job->uuid.'/result');
        } catch (ConnectionException) {
            return;
        }
        if (! $response->ok()) {
            return;
        }

        $body = $response->body();
        $mime = $job->kind === 'image' ? 'image/png' : 'video/mp4';
        $extension = $job->kind === 'image' ? 'png' : 'mp4';
        if (! $this->looksLike($body, $extension)) {
            $job->update(['status' => MediaJob::FAILED, 'error_code' => 'bad_output', 'finished_at' => now()]);

            return;
        }

        $path = "media/u{$job->user_id}/{$job->uuid}.{$extension}";
        $disk = Storage::disk('local');
        $disk->put($path, $body);
        if (! $disk->exists($path) || $disk->size($path) !== strlen($body) || hash('sha256', (string) $disk->get($path)) !== hash('sha256', $body)) {
            $disk->delete($path);

            return; // try again on the next pass; the GPU copy is still there
        }

        $job->update([
            'status' => MediaJob::COMPLETED,
            'output_path' => $path,
            'output_mime' => $mime,
            'output_size' => strlen($body),
            'started_at' => $job->started_at ?? now(),
            'finished_at' => now(),
        ]);
        $this->forget($job);
    }

    private function looksLike(string $body, string $extension): bool
    {
        if (strlen($body) < 64) {
            return false;
        }

        return $extension === 'png' ? str_starts_with($body, "\x89PNG\r\n\x1a\n") : substr($body, 4, 4) === 'ftyp';
    }

    private function forget(MediaJob $job): void
    {
        try {
            $this->client()->timeout(15)->delete('/jobs/'.$job->uuid);
        } catch (Throwable) {
            // Left on the GPU machine; it holds no user data beyond this job and is removed on rebuild.
        }
    }

    private function code(Response $response, string $fallback): string
    {
        $detail = $response->json('detail');

        return is_string($detail) ? substr($detail, 0, 40) : $fallback;
    }

    private function client(): PendingRequest
    {
        return Http::baseUrl(rtrim((string) config('najem_media.url'), '/'))
            ->withToken((string) config('najem_media.token'))
            ->acceptJson();
    }
}
