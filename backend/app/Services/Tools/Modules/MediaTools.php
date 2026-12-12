<?php

namespace App\Services\Tools\Modules;

use App\Models\MediaJob;
use App\Services\Media\MediaService;
use App\Services\Tools\Registry\ToolContext;
use App\Services\Tools\Registry\ToolModule;
use App\Services\Tools\Registry\ToolRefusal;
use App\Services\Tools\Registry\ToolSpec;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * Images and short videos for the visual assistant, on Najem's own GPU machine (the media
 * service). Same limits as the Image and Video screens; nothing is sent to an outside generator.
 */
final class MediaTools implements ToolModule
{
    public function __construct(private readonly MediaService $media) {}

    public function tools(): array
    {
        return [
            new ToolSpec(
                'media_generate', 'توليد صورة أو فيديو', 'Generate an image or video',
                'Generates an image, or a short video (5 to 30 seconds), from a description on Najem\'s own GPU. Runs in the background; the result appears in Image and Video. Write the description in English for best results.',
                ['type' => 'object', 'properties' => [
                    'kind' => ['type' => 'string', 'enum' => ['image', 'video']],
                    'prompt' => ['type' => 'string', 'description' => 'What to show, in detail'],
                    'aspect' => ['type' => 'string', 'enum' => ['landscape', 'portrait', 'square']],
                    'duration' => ['type' => 'integer', 'description' => 'Video seconds: 5, 10, 15, 20 or 30'],
                ], 'required' => ['kind', 'prompt']],
                ['job_id' => 'media job', 'status' => 'queued', 'url' => 'where it appears'],
                'media.use', 'engine', 'compute', ['visual'], 6,
                function (ToolContext $ctx, array $in) {
                    $kind = in_array($in['kind'] ?? null, ['image', 'video'], true) ? $in['kind'] : 'image';
                    $prompt = trim((string) ($in['prompt'] ?? ''));
                    if (mb_strlen($prompt) < 3 || mb_strlen($prompt) > 2000) {
                        throw new ToolRefusal('bad_input', 'الوصف قصير جداً أو طويل جداً.');
                    }
                    $health = $this->media->health();
                    if ($health === null || ! ($health['ready'][$kind] ?? false)) {
                        throw new ToolRefusal('engine_not_ready', 'خادم التوليد غير متصل الآن.');
                    }
                    $user = $ctx->workspace->user;
                    if ($user->role !== 'admin') {
                        if (MediaJob::query()->where('user_id', $user->id)->whereIn('status', MediaJob::ACTIVE)->count() >= config('najem_media.max_active_per_user')) {
                            throw new ToolRefusal('limit', 'لديك طلبات قيد التنفيذ. انتظر حتى ينتهي أحدها.');
                        }
                        $today = MediaJob::query()->where('user_id', $user->id)->where('kind', $kind)->where('created_at', '>=', now()->startOfDay())->where('status', '!=', MediaJob::FAILED)->count();
                        if ($today >= (int) config($kind === 'image' ? 'najem_media.daily_images_per_user' : 'najem_media.daily_videos_per_user')) {
                            throw new ToolRefusal('limit', 'بلغت الحد اليومي لهذا النوع.');
                        }
                    }
                    $params = ['aspect' => in_array($in['aspect'] ?? null, ['landscape', 'portrait', 'square'], true) ? $in['aspect'] : 'landscape', 'seed' => random_int(1, 2_000_000_000)];
                    if ($kind === 'video') {
                        $durations = $health['capabilities']['video']['durations'] ?? [5, 10, 15, 20, 30];
                        $duration = (int) ($in['duration'] ?? 5);
                        if (! in_array($duration, $durations, true)) {
                            throw new ToolRefusal('bad_input', 'مدد الفيديو المتاحة: '.implode('، ', $durations).' ثانية.');
                        }
                        $params += ['quality' => 'standard', 'duration' => $duration, 'mode' => 'text'];
                    }
                    $job = DB::transaction(fn () => MediaJob::create([
                        'uuid' => (string) Str::uuid(), 'user_id' => $user->id, 'kind' => $kind, 'mode' => 'text', 'prompt' => $prompt,
                        'params' => $params, 'idempotency_key' => 'agent-'.Str::random(20), 'status' => MediaJob::QUEUED,
                    ]));
                    dispatch(fn () => app(MediaService::class)->advance())->afterResponse();

                    return ['job_id' => $job->uuid, 'status' => $job->status, 'url' => '/media?job='.$job->uuid];
                },
                writes: true, requires: 'gpu',
            ),
        ];
    }
}
