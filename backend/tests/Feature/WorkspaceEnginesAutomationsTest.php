<?php

namespace Tests\Feature;

use App\Models\Doc;
use App\Models\NajemNotification;
use App\Models\Task;
use App\Models\ToolCall;
use App\Models\ToolJob;
use App\Models\User;
use App\Services\Docs\RichText;
use App\Services\Tools\NajemTools;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Process\PendingProcess;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Process;
use Illuminate\Support\Facades\Storage;
use Tests\Feature\Concerns\WorkspaceFixtures;
use Tests\TestCase;

class WorkspaceEnginesAutomationsTest extends TestCase
{
    use RefreshDatabase;
    use WorkspaceFixtures;

    private const MEETING = 'نرحب بكم في اجتماع فريق المبيعات. حققنا نمواً بنسبة خمسة عشر بالمئة. اتفقنا على اعتماد الخطة الجديدة للربع القادم. على سالم أن يرسل العرض للعميل يوم الخميس. يجب تجهيز تقرير المخزون غداً.';

    private string $engines;

    protected function setUp(): void
    {
        parent::setUp();
        config(['najem_orchestrator.token' => 'test-token']);
        Storage::fake('local');
        Cache::flush();
        // Wednesday 16 December 2026, 10:00 in Dubai.
        $this->travelTo(CarbonImmutable::parse('2026-12-16 06:00:00', 'UTC'));
    }

    /** Engine files in place and verified; the processes are stand-ins that write real outputs. */
    private function enginesReady(string $heard = self::MEETING): void
    {
        $this->engines = sys_get_temp_dir().'/najem-engines-'.uniqid();
        mkdir($this->engines.'/voices', 0777, true);
        foreach (['transcribe.py', 'speak.py', 'speak_silma.py', 'voices/silma-ref.wav', 'voices/silma-ref.txt'] as $f) {
            touch("{$this->engines}/$f");
        }
        file_put_contents("{$this->engines}/verified.json", json_encode(['speech' => true, 'speech_ar' => true, 'transcription' => true]));
        config(['najem_engines.dir' => $this->engines, 'najem_engines.python' => PHP_BINARY, 'najem_engines.speech.silma.python' => PHP_BINARY]);
        Process::fake(function (PendingProcess $process) use ($heard) {
            $args = $process->command;
            $out = $args[array_search('--output', $args, true) + 1];
            if (str_ends_with($args[1], 'transcribe.py')) {
                $segments = array_map(fn ($s, $i) => ['start' => $i * 5, 'end' => $i * 5 + 5, 'text' => $s], explode('. ', $heard), array_keys(explode('. ', $heard)));
                file_put_contents($out, json_encode(['language' => 'ar', 'duration' => 30, 'text' => $heard, 'segments' => $segments, 'model' => 'large-v3-turbo', 'seconds' => 4], JSON_UNESCAPED_UNICODE));
            } else {
                file_put_contents($out, str_repeat("\0", 44 + 44100));
            }

            return Process::result('{"progress": 1}');
        });
    }

    private function enable(User $holder, string $key, array $settings = []): void
    {
        $this->putJson("/api/v1/automations/$key", ['user_id' => $holder->id, 'enabled' => true, 'settings' => $settings], $this->headers())->assertOk()->assertJsonPath('zero_api', true);
    }

    private function upload(User $user, string $kind = 'audio', bool $transcribe = true): string
    {
        $h = $this->headers();
        $id = $this->postJson('/api/v1/recordings', ['user_id' => $user->id, 'title' => 'اجتماع المبيعات', 'kind' => $kind, 'mime' => 'audio/webm;codecs=opus', 'transcribe' => $transcribe], $h)->assertCreated()->json('id');
        $this->call('PUT', "/api/v1/recordings/$id/chunks/0?user_id={$user->id}", [], [], [], $this->transportHeaders(), 'first-piece');
        $this->call('PUT', "/api/v1/recordings/$id/chunks/0?user_id={$user->id}", [], [], [], $this->transportHeaders(), 'first-piece');
        $this->call('PUT', "/api/v1/recordings/$id/chunks/2?user_id={$user->id}", [], [], [], $this->transportHeaders(), 'skipped')->assertStatus(422);
        $this->call('PUT', "/api/v1/recordings/$id/chunks/1?user_id={$user->id}", [], [], [], $this->transportHeaders(), '-second')->assertOk()->assertJsonPath('chunks', 2);
        $this->postJson("/api/v1/recordings/$id/complete", ['user_id' => $user->id, 'duration_seconds' => 30], $h)->assertOk();

        return $id;
    }

    private function transportHeaders(): array
    {
        return ['HTTP_AUTHORIZATION' => 'Bearer test-token', 'CONTENT_TYPE' => 'application/octet-stream'];
    }

    public function test_recordings_upload_in_order_play_and_share_and_engines_are_never_faked(): void
    {
        [$holder, $member] = $this->team();
        $id = $this->upload($member, 'screen', false);
        $this->assertSame("first-piece-second", file_get_contents($this->get("/api/v1/recordings/$id/file?user_id={$holder->id}", $this->headers())->assertOk()->baseResponse->getFile()->getPathname()));
        $this->getJson("/api/v1/recordings/$id?user_id={$this->holder()->id}", $this->headers())->assertNotFound();

        // Without the engine on the server, transcribing is refused, not pretended.
        $this->postJson("/api/v1/recordings/$id/transcribe", ['user_id' => $member->id], $this->headers())->assertStatus(503)->assertJsonPath('code', 'engine_not_ready');
        $this->assertNotContains('transcribe_recording', array_column(NajemTools::for($member->id, 'فرّغ التسجيل')->definitions(), 'name'));

        $link = $this->postJson("/api/v1/recordings/$id/links", ['user_id' => $member->id, 'days' => 1], $this->headers())->assertCreated()->json('token');
        $this->getJson("/api/v1/recordings/shared/$link", $this->headers())->assertOk()->assertJsonPath('title', 'اجتماع المبيعات');
    }

    public function test_recording_to_minutes_and_tasks_runs_without_paid_calls(): void
    {
        $this->enginesReady();
        [$holder, $member] = $this->team();
        $member->forceFill(['name' => 'سالم الكعبي'])->save();
        $this->enable($holder, 'meeting_minutes');
        $this->enable($holder, 'knowledge_index');

        $id = $this->upload($member);
        $show = $this->getJson("/api/v1/recordings/$id?user_id={$holder->id}", $this->headers())->assertOk();
        $this->assertSame('completed', $show->json('job.status'));
        $this->assertSame(self::MEETING, $show->json('transcript.text'));

        $minutes = Doc::query()->where('title', 'محضر: اجتماع المبيعات')->firstOrFail();
        $this->assertStringContainsString('اتفقنا على اعتماد الخطة', $minutes->text);
        $tasks = Task::query()->orderBy('id')->get();
        $this->assertCount(2, $tasks);
        $this->assertSame($member->id, $tasks[0]->assignee_id);
        $this->assertSame('2026-12-17', $tasks[0]->due_date->toDateString()); // Thursday
        $this->assertSame('2026-12-17', $tasks[1]->due_date->toDateString()); // tomorrow
        $this->assertTrue(ToolCall::query()->where('source', 'automation')->where('tool', 'task_create')->exists());
        $this->assertSame(0, ToolCall::query()->where('cost_class', 'api')->count());
        // The knowledge index lists the minutes.
        $this->assertStringContainsString('محضر: اجتماع المبيعات', Doc::query()->where('title', 'فهرس المعرفة')->value('text') ?? '');
    }

    public function test_booking_to_meeting_file_with_a_preparation_task(): void
    {
        $holder = $this->holder();
        $this->enable($holder, 'booking_brief');
        $type = $this->postJson('/api/v1/bookings/types', ['user_id' => $holder->id, 'title' => 'استشارة', 'duration_minutes' => 60], $this->headers())->json();
        $start = $this->getJson("/api/v1/book/{$type['slug']}?from=2026-12-21&days=1", $this->headers())->json('slots.0.start');
        $this->postJson("/api/v1/book/{$type['slug']}", ['start' => $start, 'name' => 'مريم', 'email' => 'm@example.test', 'notes' => 'تريد عرض سعر'], $this->headers())->assertCreated();

        $doc = Doc::query()->where('title', 'like', 'اجتماع: مريم%')->firstOrFail();
        $this->assertStringContainsString('تريد عرض سعر', $doc->text);
        $prep = Task::query()->where('title', 'التحضير لاجتماع مريم')->firstOrFail();
        $this->assertSame('2026-12-20', $prep->due_date->toDateString());
        $this->assertSame($holder->id, $prep->assignee_id);
    }

    public function test_voice_commands_act_through_the_tools(): void
    {
        [$holder, $member] = $this->team();
        $this->postJson('/api/v1/voice-command', ['user_id' => $member->id, 'text' => 'أنشئ مهمة'], $this->headers())->assertStatus(409);
        $this->enable($holder, 'voice_command');

        $this->postJson('/api/v1/voice-command', ['user_id' => $member->id, 'text' => 'أنشئ مهمة مراجعة عقد المورد غداً'], $this->headers())->assertStatus(202);
        $task = Task::query()->firstOrFail();
        $this->assertSame('مراجعة عقد المورد', $task->title);
        $this->assertSame($member->id, $task->assignee_id);
        $this->assertSame('2026-12-17', $task->due_date->toDateString());

        $this->postJson('/api/v1/voice-command', ['user_id' => $member->id, 'text' => 'ما هي مهامي؟'], $this->headers())->assertStatus(202);
        $this->assertStringContainsString('مراجعة عقد المورد', NajemNotification::query()->where('kind', 'voice.reply')->latest('id')->value('title'));

        // A spoken command goes through the transcription engine first.
        $this->enginesReady('دوّن ملاحظة العميل يفضل التواصل صباحاً');
        $id = $this->upload($member, 'audio', false);
        $this->postJson('/api/v1/voice-command', ['user_id' => $member->id, 'recording' => $id], $this->headers())->assertStatus(202);
        $this->assertStringContainsString('العميل يفضل التواصل صباحاً', Doc::query()->where('title', 'like', 'ملاحظة صوتية%')->value('text'));
    }

    public function test_project_follow_up_and_document_to_audio(): void
    {
        $this->enginesReady();
        [$holder, $member] = $this->team();
        $this->enable($holder, 'project_followup');
        $this->enable($holder, 'doc_to_media', ['voice' => 'en']);
        $this->postJson('/api/v1/projects/tasks', ['user_id' => $holder->id, 'title' => 'فاتورة المورد', 'assignee_id' => $member->id, 'due_date' => '2026-12-14'], $this->headers())->assertCreated();
        $this->postJson('/api/v1/automations/project_followup/run', ['user_id' => $holder->id], $this->headers())->assertStatus(202);
        $this->assertSame(1, NajemNotification::query()->where('user_id', $member->id)->where('kind', 'task.overdue')->count());
        // The same day again: no second reminder.
        $this->postJson('/api/v1/automations/project_followup/run', ['user_id' => $holder->id], $this->headers())->assertStatus(202);
        $this->assertSame(1, NajemNotification::query()->where('user_id', $member->id)->where('kind', 'task.overdue')->count());

        // A member cannot change automations.
        $this->putJson('/api/v1/automations/doc_to_media', ['user_id' => $member->id, 'enabled' => false], $this->headers())->assertForbidden();

        $this->postJson('/api/v1/docs', ['user_id' => $member->id, 'title' => 'نشرة الأسبوع', 'markdown' => 'أخبار الفريق', 'tags' => ['للنشر']], $this->headers())->assertCreated();
        $job = ToolJob::query()->where('kind', 'speak')->firstOrFail();
        $this->assertSame(ToolJob::COMPLETED, $job->status);
        $this->get("/api/v1/voice/{$job->uuid}/file?user_id={$member->id}", $this->headers())->assertOk();
    }

    public function test_voices_without_a_commercial_licence_are_not_offered(): void
    {
        $this->enginesReady();
        [$holder] = $this->team();
        $list = $this->getJson("/api/v1/voice?user_id={$holder->id}", $this->headers())->assertOk();
        $this->assertSame(['ar', 'en'], array_column($list->json('voices'), 'id'));
        $this->assertSame(['ar_kareem'], array_column($list->json('withheld'), 'id'));
        $this->postJson('/api/v1/voice', ['user_id' => $holder->id, 'text' => 'مرحبا', 'voice' => 'ar_kareem', 'idempotency_key' => 'licence-test-1'], $this->headers())
            ->assertForbidden()->assertJsonPath('code', 'licence_not_cleared');
        $this->assertSame(0, ToolJob::query()->count());

        // Only the owner's explicit setting turns such a voice on.
        config(['najem_engines.speech.uncleared_voices' => true]);
        $this->postJson('/api/v1/voice', ['user_id' => $holder->id, 'text' => 'مرحبا', 'voice' => 'ar_kareem', 'idempotency_key' => 'licence-test-2'], $this->headers())->assertStatus(202);
    }

    public function test_arabic_speech_runs_on_its_own_engine_and_only_when_verified(): void
    {
        $this->enginesReady();
        [$holder] = $this->team();
        $this->postJson('/api/v1/voice', ['user_id' => $holder->id, 'text' => 'مرحبا بكم في نجم', 'voice' => 'ar', 'idempotency_key' => 'silma-test-1'], $this->headers())->assertStatus(202);
        $job = ToolJob::query()->firstOrFail();
        $this->assertSame(ToolJob::COMPLETED, $job->status);
        Process::assertRan(fn ($p) => str_ends_with($p->command[1], 'speak_silma.py') && in_array('--ref-audio', $p->command, true));
        Process::assertDidntRun(fn ($p) => str_ends_with($p->command[1], '/speak.py'));

        // Too long for the slower Arabic engine.
        $this->postJson('/api/v1/voice', ['user_id' => $holder->id, 'text' => str_repeat('كلمة ', 1000), 'voice' => 'ar', 'idempotency_key' => 'silma-test-2'], $this->headers())
            ->assertStatus(422)->assertJsonPath('code', 'too_long');

        // Without a passed self-test the Arabic voice is not offered, and English still is.
        file_put_contents("{$this->engines}/verified.json", json_encode(['speech' => true, 'speech_ar' => false, 'transcription' => true]));
        Cache::flush();
        $list = $this->getJson("/api/v1/voice?user_id={$holder->id}", $this->headers())->assertOk();
        $this->assertSame(['en'], array_column($list->json('voices'), 'id'));
        $this->postJson('/api/v1/voice', ['user_id' => $holder->id, 'text' => 'مرحبا', 'voice' => 'ar', 'idempotency_key' => 'silma-test-3'], $this->headers())
            ->assertStatus(503)->assertJsonPath('code', 'engine_not_ready');
    }

    public function test_engine_failures_retry_then_fail_without_a_paid_fallback(): void
    {
        $this->enginesReady();
        Process::fake(fn () => Process::result('', 'model crashed', 1));
        [$holder] = $this->team();
        $job = app(\App\Services\Engines\ToolJobs::class)->submit(\App\Services\Workspace\Workspace::of($holder), 'speak', ['text' => 'مرحبا', 'voice' => 'ar'], 'retry-test');
        // Each retry waits; once it is due, the next delivery runs it. Three attempts, then failed.
        for ($i = 0; $i < 3; $i++) {
            $this->travel(10)->minutes();
            \App\Jobs\RunToolJob::dispatchSync($job->id);
        }
        $job->refresh();
        $this->assertSame(ToolJob::FAILED, $job->status);
        $this->assertSame(3, $job->attempts);
        $this->assertSame('engine_error', $job->error_code);
        $this->assertSame(1, NajemNotification::query()->where('kind', 'job.failed')->count());
    }
}
