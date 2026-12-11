<?php

namespace Tests\Feature;

use App\Models\MediaJob;
use App\Models\User;
use App\Services\Media\MediaService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

class MediaJobsTest extends TestCase
{
    use RefreshDatabase;

    private const PNG = "\x89PNG\r\n\x1a\n";

    /** @var array<string, string> remote status by job id */
    private array $remote = [];

    protected function setUp(): void
    {
        parent::setUp();
        config(['najem_orchestrator.token' => 'test-token', 'najem_media.url' => 'http://gpu.test', 'najem_media.token' => 'media-secret']);
        Storage::fake('local');
        Cache::flush();
    }

    private function headers(): array
    {
        return ['Authorization' => 'Bearer test-token'];
    }

    /** A stand-in for media-service/server.py that keeps each job's status in $this->remote. */
    private function fakeService(array $ready = ['image' => true, 'video' => true], ?string $result = null): void
    {
        Http::fake(function (Request $request) use ($ready, $result) {
            $this->assertSame('Bearer media-secret', $request->header('Authorization')[0]);
            $path = parse_url($request->url(), PHP_URL_PATH);
            if ($path === '/health') {
                return Http::response(['engine' => 'real', 'ready' => $ready, 'capabilities' => ['video' => ['durations' => [5, 10, 30]]], 'models' => ['video' => ['name' => 'LTX-2.5 22B distilled']], 'gpu' => ['name' => 'RTX PRO 6000']]);
            }
            if ($path === '/jobs' && $request->method() === 'POST') {
                $id = collect($request->data())->firstWhere('name', 'id')['contents'];
                $this->remote[$id] ??= 'queued';

                return Http::response(['id' => $id, 'status' => $this->remote[$id]], 201);
            }
            if (preg_match('#^/jobs/([0-9a-f-]+)(/result)?$#', $path, $m)) {
                if (! isset($this->remote[$m[1]])) {
                    return Http::response(['detail' => 'not_found'], 404);
                }
                if ($request->method() === 'DELETE') {
                    unset($this->remote[$m[1]]);

                    return Http::response(['deleted' => true]);
                }
                if (isset($m[2])) {
                    return Http::response($result ?? self::PNG.str_repeat('x', 200));
                }

                return Http::response(['id' => $m[1], 'status' => $this->remote[$m[1]], 'error' => $this->remote[$m[1]] === 'failed' ? 'gpu_memory' : null]);
            }

            return Http::response([], 500);
        });
    }

    private function make(User $user, array $fields = []): \Illuminate\Testing\TestResponse
    {
        return $this->withHeaders($this->headers() + ['Accept' => 'application/json'])->post('/api/v1/media/jobs', $fields + [
            'user_id' => $user->id, 'kind' => 'image', 'prompt' => 'A falcon over Dubai creek at dawn', 'aspect' => 'square', 'idempotency_key' => 'press-0001',
        ]);
    }

    public function test_without_a_service_the_screens_say_so_and_nothing_is_queued(): void
    {
        config(['najem_media.url' => null]);
        $user = User::factory()->create();
        $this->withHeaders($this->headers())->getJson('/api/v1/media/capabilities?user_id='.$user->id)
            ->assertOk()->assertJson(['available' => false, 'reason' => 'not_configured', 'image' => ['ready' => false]]);
        $this->make($user)->assertStatus(503);
        $this->assertSame(0, MediaJob::query()->count());
    }

    public function test_an_image_goes_to_the_gpu_and_is_kept_on_najems_disk_before_it_counts_as_done(): void
    {
        $this->fakeService();
        $user = User::factory()->create();
        $id = $this->make($user)->assertCreated()->assertJson(['status' => 'queued', 'kind' => 'image'])->json('id');
        $service = app(MediaService::class);

        $service->advance();
        $this->assertSame('submitted', MediaJob::query()->where('uuid', $id)->value('status'));

        $this->remote[$id] = 'running';
        $service->advance();
        $this->assertSame('running', MediaJob::query()->where('uuid', $id)->value('status'));

        $this->remote[$id] = 'done';
        $service->advance();
        $job = MediaJob::query()->where('uuid', $id)->first();
        $this->assertSame('completed', $job->status);
        Storage::disk('local')->assertExists($job->output_path);
        $this->assertStringStartsWith("media/u{$user->id}/", $job->output_path);
        // The GPU machine's copy is removed once Najem holds the file.
        $this->assertArrayNotHasKey($id, $this->remote);

        $file = $this->withHeaders($this->headers())->get("/api/v1/media/jobs/$id/file?user_id={$user->id}")->assertOk();
        $this->assertSame('image/png', $file->headers->get('content-type'));
        $this->assertStringStartsWith(self::PNG, $file->streamedContent());

        // Someone else's job is not found, file or status.
        $other = User::factory()->create();
        $this->withHeaders($this->headers())->get("/api/v1/media/jobs/$id/file?user_id={$other->id}")->assertNotFound();
        $this->withHeaders($this->headers())->getJson("/api/v1/media/jobs/$id?user_id={$other->id}")->assertNotFound();
        $this->assertCount(0, $this->withHeaders($this->headers())->getJson("/api/v1/media/jobs?user_id={$other->id}")->json('jobs'));
    }

    public function test_pressing_twice_makes_one_job(): void
    {
        $this->fakeService();
        $user = User::factory()->create();
        $first = $this->make($user)->assertCreated()->json('id');
        $second = $this->make($user)->assertOk()->json('id');
        $this->assertSame($first, $second);
        $this->assertSame(1, MediaJob::query()->count());
        // Sending it to the GPU twice is also answered with the one job there.
        app(MediaService::class)->advance();
        MediaJob::query()->update(['status' => 'queued']);
        app(MediaService::class)->advance();
        $this->assertCount(1, $this->remote);
    }

    public function test_a_failure_on_the_gpu_is_reported_and_a_lost_job_is_sent_again(): void
    {
        $this->fakeService();
        $user = User::factory()->create();
        $id = $this->make($user)->json('id');
        app(MediaService::class)->advance();

        $this->remote[$id] = 'failed';
        app(MediaService::class)->advance();
        $this->withHeaders($this->headers())->getJson("/api/v1/media/jobs/$id?user_id={$user->id}")->assertJson(['status' => 'failed', 'error' => 'gpu_memory', 'has_file' => false]);
        $this->withHeaders($this->headers())->get("/api/v1/media/jobs/$id/file?user_id={$user->id}")->assertNotFound();

        // The GPU machine was replaced and no longer knows a running job: it goes back to the queue.
        $lost = $this->make($user, ['idempotency_key' => 'press-0002'])->json('id');
        app(MediaService::class)->advance();
        unset($this->remote[$lost]);
        MediaJob::query()->where('uuid', $lost)->update(['status' => 'running']);
        app(MediaService::class)->advance();
        $this->assertContains(MediaJob::query()->where('uuid', $lost)->value('status'), ['queued', 'submitted']);
    }

    public function test_a_broken_file_is_not_called_complete(): void
    {
        $this->fakeService(result: '<html>error</html>'.str_repeat(' ', 100));
        $user = User::factory()->create();
        $id = $this->make($user)->json('id');
        app(MediaService::class)->advance();
        $this->remote[$id] = 'done';
        app(MediaService::class)->advance();
        $job = MediaJob::query()->where('uuid', $id)->first();
        $this->assertSame(['failed', 'bad_output', null], [$job->status, $job->error_code, $job->output_path]);
    }

    public function test_video_from_an_uploaded_or_generated_image(): void
    {
        $this->fakeService();
        $user = User::factory()->create();
        $video = ['kind' => 'video', 'aspect' => 'landscape', 'quality' => 'standard', 'duration' => 5, 'mode' => 'image'];

        $this->make($user, $video + ['idempotency_key' => 'press-0101'])->assertStatus(422);
        $upload = UploadedFile::fake()->image('still.png', 640, 360);
        $this->make($user, $video + ['idempotency_key' => 'press-0102', 'image' => $upload])->assertCreated()->assertJson(['mode' => 'image', 'duration' => 5]);

        // «تحويل إلى فيديو» from a finished image of the same account only.
        $image = $this->make($user, ['idempotency_key' => 'press-0103'])->json('id');
        Storage::disk('local')->put("media/u{$user->id}/$image.png", self::PNG.'x');
        MediaJob::query()->where('uuid', $image)->update(['status' => 'completed', 'output_path' => "media/u{$user->id}/$image.png"]);
        $from = $this->make($user, $video + ['idempotency_key' => 'press-0104', 'source_job' => $image])->assertCreated()->json('id');
        Storage::disk('local')->assertExists(MediaJob::query()->where('uuid', $from)->value('input_path'));

        $stranger = User::factory()->create();
        $this->make($stranger, $video + ['idempotency_key' => 'press-0105', 'source_job' => $image])->assertStatus(422);

        // Sizes and durations outside what the installed model takes are refused.
        $this->make($user, ['kind' => 'video', 'aspect' => 'landscape', 'quality' => 'ultra', 'duration' => 5, 'idempotency_key' => 'press-0106'])->assertStatus(422);
        $this->make($user, ['kind' => 'video', 'aspect' => 'landscape', 'quality' => 'high', 'duration' => 9, 'idempotency_key' => 'press-0107'])->assertStatus(422);
        // Never longer than 30 seconds, whatever the service offers.
        $this->make($user, ['kind' => 'video', 'aspect' => 'landscape', 'quality' => 'standard', 'duration' => 31, 'idempotency_key' => 'press-0108'])
            ->assertStatus(422)->assertJsonPath('errors.duration.0', 'أطول مدة للفيديو 30 ثانية.');
    }

    public function test_limits_and_readiness(): void
    {
        $this->fakeService(ready: ['image' => true, 'video' => false]);
        config(['najem_media.max_active_per_user' => 1]);
        $user = User::factory()->create();
        $this->make($user, ['kind' => 'video', 'aspect' => 'landscape', 'quality' => 'standard', 'duration' => 5, 'idempotency_key' => 'press-0201'])
            ->assertStatus(503)->assertJson(['reason' => 'model_not_ready']);
        $this->make($user)->assertCreated();
        $this->make($user, ['idempotency_key' => 'press-0202'])->assertStatus(429);

        $caps = $this->withHeaders($this->headers())->getJson('/api/v1/media/capabilities?user_id='.$user->id)->assertOk();
        $caps->assertJson(['available' => true, 'image' => ['ready' => true], 'video' => ['ready' => false]]);
        $this->assertArrayNotHasKey('server', $caps->json()); // GPU details are for administrators

        $admin = User::factory()->create();
        $admin->forceFill(['role' => 'admin'])->save();
        $this->assertSame('RTX PRO 6000', $this->withHeaders($this->headers())->getJson('/api/v1/media/capabilities?user_id='.$admin->id)->json('server.gpu.name'));
    }
}
