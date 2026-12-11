<?php

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\MediaJob;
use App\Models\User;
use App\Services\Media\MediaService;
use App\Services\PlanLimits;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpFoundation\StreamedResponse;

/**
 * The Image and Video screens: what the installed models can do, an account's generation
 * history, new requests, and the finished files. The BFF sends the signed-in account's id;
 * every job and file is looked up under that account only.
 */
class MediaController extends Controller
{
    // The options the service accepts (media-service/server.py); the live list comes from its health.
    private const IMAGE_ASPECTS = ['square', 'landscape', 'portrait'];

    private const VIDEO_ASPECTS = ['landscape', 'portrait', 'square'];

    private const VIDEO_QUALITIES = ['standard', 'high'];

    // Seconds. Najem never makes a clip longer than 30 seconds; the service makes long ones in parts.
    private const VIDEO_DURATIONS = [5, 10, 15, 20, 30];

    private const VIDEO_MAX_SECONDS = 30;

    public function __construct(private readonly MediaService $media, private readonly PlanLimits $limits) {}

    public function capabilities(Request $request): JsonResponse
    {
        $user = $this->user($request);
        $health = $this->media->health();
        $ready = $health['ready'] ?? ['image' => false, 'video' => false];
        $caps = $health['capabilities'] ?? [];

        $payload = [
            'available' => $health !== null,
            'reason' => ! $this->media->configured() ? 'not_configured' : ($health === null ? 'unreachable' : null),
            'image' => ['ready' => (bool) ($ready['image'] ?? false), 'aspects' => $caps['image']['aspects'] ?? self::IMAGE_ASPECTS],
            'video' => [
                'ready' => (bool) ($ready['video'] ?? false),
                'modes' => $caps['video']['modes'] ?? ['text', 'image'],
                'aspects' => $caps['video']['aspects'] ?? self::VIDEO_ASPECTS,
                'qualities' => $caps['video']['qualities'] ?? self::VIDEO_QUALITIES,
                'durations' => $caps['video']['durations'] ?? self::VIDEO_DURATIONS,
                'sizes' => $caps['video']['sizes'] ?? null,
                'frame_rate' => $caps['video']['frame_rate'] ?? 24,
                'max_input_mb' => (int) (config('najem_media.max_input_kb') / 1024),
            ],
            'usage' => $this->usage($user),
        ];
        if ($user->role === 'admin' && $health !== null) {
            // Server details for administrators only: which engine and models, and the GPU.
            $payload['server'] = ['engine' => $health['engine'] ?? null, 'models' => $health['models'] ?? null, 'gpu' => $health['gpu'] ?? null, 'active_jobs' => $health['active_jobs'] ?? null];
        }

        return response()->json($payload);
    }

    public function index(Request $request): JsonResponse
    {
        $user = $this->user($request);
        $kind = $request->query('kind');
        $jobs = MediaJob::query()->where('user_id', $user->id)
            ->when(in_array($kind, ['image', 'video'], true), fn ($q) => $q->where('kind', $kind))
            ->latest('id')->limit(40)->get();

        return response()->json(['jobs' => $jobs->map(fn (MediaJob $job) => $this->row($job))->values()]);
    }

    public function store(Request $request): JsonResponse
    {
        $user = $this->user($request);
        $data = $request->validate([
            'kind' => ['required', Rule::in(['image', 'video'])],
            'prompt' => ['required', 'string', 'min:3', 'max:2000'],
            'aspect' => ['required', 'string'],
            'quality' => ['required_if:kind,video', 'nullable', 'string'],
            'duration' => ['required_if:kind,video', 'nullable', 'integer', 'min:1', 'max:'.self::VIDEO_MAX_SECONDS],
            'mode' => ['nullable', Rule::in(['text', 'image'])],
            'idempotency_key' => ['required', 'string', 'regex:/^[A-Za-z0-9-]{8,64}$/'],
            'image' => ['nullable', 'file', 'max:'.config('najem_media.max_input_kb'), 'mimetypes:image/png,image/jpeg,image/webp'],
            'source_job' => ['nullable', 'uuid'],
        ], [
            'prompt.required' => 'اكتب وصفاً لما تريد توليده.',
            'prompt.min' => 'الوصف قصير جداً.',
            'prompt.max' => 'الوصف أطول من 2000 حرف.',
            'duration.max' => 'أطول مدة للفيديو 30 ثانية.',
            'image.max' => 'الحد الأقصى للصورة 10 ميغابايت.',
            'image.mimetypes' => 'الصور المقبولة: PNG وJPEG وWebP.',
        ]);

        // The same press of the button sent twice: answer with the first job.
        if ($existing = MediaJob::query()->where('user_id', $user->id)->where('idempotency_key', $data['idempotency_key'])->first()) {
            return response()->json($this->row($existing));
        }

        $kind = $data['kind'];
        $aspects = $kind === 'image' ? self::IMAGE_ASPECTS : self::VIDEO_ASPECTS;
        if (! in_array($data['aspect'], $aspects, true)) {
            throw ValidationException::withMessages(['aspect' => 'اختر أبعاداً من القائمة.']);
        }
        $mode = $kind === 'video' ? ($data['mode'] ?? 'text') : 'text';

        $health = $this->media->health();
        if (! $this->media->configured() || $health === null) {
            return response()->json(['message' => 'خدمة التوليد غير متاحة الآن. حاول لاحقاً.', 'reason' => 'unavailable'], 503);
        }
        if (! ($health['ready'][$kind] ?? false)) {
            return response()->json(['message' => 'النموذج غير جاهز على خادم التوليد بعد.', 'reason' => 'model_not_ready'], 503);
        }
        if ($kind === 'video') {
            // Only what the installed model offers right now (from the service's own health report).
            $offered = $health['capabilities']['video'] ?? [];
            if (! in_array((int) $data['duration'], $offered['durations'] ?? self::VIDEO_DURATIONS, true)) {
                throw ValidationException::withMessages(['duration' => 'اختر مدة من القائمة.']);
            }
            if (! in_array($data['quality'], $offered['qualities'] ?? self::VIDEO_QUALITIES, true)) {
                throw ValidationException::withMessages(['quality' => 'اختر جودة من القائمة.']);
            }
        }
        if ($refusal = $this->refusal($user, $kind)) {
            return response()->json(['message' => $refusal, 'reason' => 'limit'], 429);
        }

        $uuid = (string) Str::uuid();
        $inputPath = null;
        $sourceId = null;
        if ($mode === 'image') {
            if ($request->hasFile('image')) {
                $file = $request->file('image');
                $extension = match ($file->getMimeType()) { 'image/png' => 'png', 'image/webp' => 'webp', default => 'jpg' };
                $inputPath = $file->storeAs("media/u{$user->id}/inputs", "$uuid.$extension", 'local');
            } elseif (! empty($data['source_job'])) {
                // «تحويل إلى فيديو»: a finished image of this same account.
                $source = MediaJob::query()->where('user_id', $user->id)->where('uuid', $data['source_job'])
                    ->where('kind', 'image')->where('status', MediaJob::COMPLETED)->first();
                if ($source === null || ! Storage::disk('local')->exists($source->output_path)) {
                    throw ValidationException::withMessages(['source_job' => 'الصورة المختارة غير موجودة.']);
                }
                $inputPath = "media/u{$user->id}/inputs/$uuid.png";
                Storage::disk('local')->copy($source->output_path, $inputPath);
                $sourceId = $source->id;
            } else {
                throw ValidationException::withMessages(['image' => 'ارفع صورة لتحريكها.']);
            }
        }

        $params = ['aspect' => $data['aspect'], 'seed' => random_int(1, 2_000_000_000)];
        if ($kind === 'video') {
            $params += ['quality' => $data['quality'], 'duration' => (int) $data['duration'], 'mode' => $mode];
        }

        $job = DB::transaction(function () use ($user, $data, $uuid, $kind, $mode, $params, $inputPath, $sourceId) {
            // A second request with the same key that raced this one finds the first after the lock.
            $race = MediaJob::query()->where('user_id', $user->id)->where('idempotency_key', $data['idempotency_key'])->lockForUpdate()->first();

            return $race ?? MediaJob::create([
                'uuid' => $uuid, 'user_id' => $user->id, 'kind' => $kind, 'mode' => $mode, 'prompt' => trim($data['prompt']),
                'params' => $params, 'idempotency_key' => $data['idempotency_key'], 'input_path' => $inputPath,
                'source_job_id' => $sourceId, 'status' => MediaJob::QUEUED,
            ]);
        });

        if ($job->uuid === $uuid) {
            // Hand it to the GPU right after answering, instead of waiting for the next scheduled pass.
            dispatch(fn () => app(MediaService::class)->advance())->afterResponse();
        }

        return response()->json($this->row($job), 201);
    }

    public function show(Request $request, string $job): JsonResponse
    {
        return response()->json($this->row($this->owned($request, $job)));
    }

    /** The finished file, inline so the page can preview it; the BFF adds attachment for downloads. */
    public function file(Request $request, string $job): StreamedResponse
    {
        $media = $this->owned($request, $job);
        abort_unless($media->status === MediaJob::COMPLETED && $media->output_path && Storage::disk('local')->exists($media->output_path), 404, 'الملف غير موجود.');
        $name = 'najem-'.$media->kind.'-'.substr($media->uuid, 0, 8).'.'.pathinfo($media->output_path, PATHINFO_EXTENSION);

        return Storage::disk('local')->response($media->output_path, $name, ['Content-Type' => $media->output_mime, 'Cache-Control' => 'private, no-store']);
    }

    private function refusal(User $user, string $kind): ?string
    {
        if ($user->role === 'admin') {
            return null;
        }
        $active = MediaJob::query()->where('user_id', $user->id)->whereIn('status', MediaJob::ACTIVE)->count();
        if ($active >= config('najem_media.max_active_per_user')) {
            return 'لديك طلبات قيد التنفيذ. انتظر حتى ينتهي أحدها.';
        }
        $usage = $this->usage($user);
        if ($usage[$kind.'s_today'] >= $usage[$kind.'s_limit']) {
            return $kind === 'image' ? 'بلغت حد الصور اليومي. يتجدد غداً.' : 'بلغت حد الفيديو اليومي. يتجدد غداً.';
        }

        return null;
    }

    /** @return array<string, int|null> */
    private function usage(User $user): array
    {
        $today = MediaJob::query()->where('user_id', $user->id)->where('created_at', '>=', now()->startOfDay())->where('status', '!=', MediaJob::FAILED);
        $admin = $user->role === 'admin';

        return [
            'images_today' => (clone $today)->where('kind', 'image')->count(),
            'videos_today' => (clone $today)->where('kind', 'video')->count(),
            'images_limit' => $admin ? null : (int) config('najem_media.daily_images_per_user'),
            'videos_limit' => $admin ? null : (int) config('najem_media.daily_videos_per_user'),
        ];
    }

    private function owned(Request $request, string $uuid): MediaJob
    {
        $user = $this->user($request);
        $job = Str::isUuid($uuid) ? MediaJob::query()->where('user_id', $user->id)->where('uuid', $uuid)->first() : null;
        abort_if($job === null, 404, 'الطلب غير موجود.');

        return $job;
    }

    private function user(Request $request): User
    {
        $user = $this->limits->userOf($request->input('user_id'));
        abort_if($user === null, 404, 'الحساب غير موجود.');

        return $user;
    }

    /** @return array<string, mixed> */
    private function row(MediaJob $job): array
    {
        return [
            'id' => $job->uuid,
            'kind' => $job->kind,
            'mode' => $job->mode,
            'prompt' => $job->prompt,
            'aspect' => $job->params['aspect'] ?? null,
            'quality' => $job->params['quality'] ?? null,
            'duration' => $job->params['duration'] ?? null,
            'status' => $job->status,
            'error' => $job->error_code,
            'has_file' => $job->status === MediaJob::COMPLETED,
            'size' => $job->output_size,
            'created_at' => $job->created_at?->toIso8601String(),
            'started_at' => $job->started_at?->toIso8601String(),
            'finished_at' => $job->finished_at?->toIso8601String(),
        ];
    }
}
