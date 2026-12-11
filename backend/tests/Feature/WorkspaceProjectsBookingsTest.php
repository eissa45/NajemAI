<?php

namespace Tests\Feature;

use App\Models\Booking;
use App\Models\NajemNotification;
use App\Services\Tools\NajemTools;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Tests\Feature\Concerns\WorkspaceFixtures;
use Tests\TestCase;

class WorkspaceProjectsBookingsTest extends TestCase
{
    use RefreshDatabase;
    use WorkspaceFixtures;

    protected function setUp(): void
    {
        parent::setUp();
        config(['najem_orchestrator.token' => 'test-token']);
        // Monday 14 December 2026, 06:00 in Dubai.
        $this->travelTo(CarbonImmutable::parse('2026-12-14 02:00:00', 'UTC'));
    }

    public function test_board_subtasks_dependencies_and_report(): void
    {
        [$holder, $member] = $this->team();
        $stranger = $this->holder();
        $h = $this->headers();
        $project = $this->postJson('/api/v1/projects', ['user_id' => $holder->id, 'name' => 'إطلاق المتجر', 'due_date' => '2026-12-31'], $h)->assertCreated()->json('id');

        $design = $this->postJson('/api/v1/projects/tasks', ['user_id' => $holder->id, 'project' => $project, 'title' => 'التصميم', 'assignee_id' => $member->id, 'due_date' => '2026-12-10'], $h)->assertCreated()->json('task.id');
        $launch = $this->postJson('/api/v1/projects/tasks', ['user_id' => $holder->id, 'project' => $project, 'title' => 'الإطلاق'], $h)->json('task.id');
        $this->postJson('/api/v1/projects/tasks', ['user_id' => $holder->id, 'parent' => $design, 'title' => 'الشعار'], $h)->assertCreated();
        $this->postJson('/api/v1/projects/tasks', ['user_id' => $holder->id, 'project' => $project, 'title' => 'x', 'assignee_id' => $stranger->id], $h)->assertForbidden();

        // The member was told; the launch waits for the design.
        $this->assertSame(1, NajemNotification::query()->where('user_id', $member->id)->where('kind', 'task.assigned')->count());
        $this->postJson("/api/v1/projects/tasks/$launch/dependencies", ['user_id' => $holder->id, 'depends_on' => $design], $h)->assertOk();
        $this->postJson("/api/v1/projects/tasks/$design/dependencies", ['user_id' => $holder->id, 'depends_on' => $launch], $h)->assertStatus(409)->assertJsonPath('code', 'cycle');
        $this->postJson("/api/v1/projects/tasks/$launch/move", ['user_id' => $holder->id, 'status' => 'done', 'position' => 0], $h)->assertStatus(409)->assertJsonPath('code', 'blocked');

        $this->getJson("/api/v1/projects/$project?user_id={$member->id}", $h)->assertOk()->assertJsonCount(2, 'tasks')
            ->assertJsonPath('tasks.0.subtasks.total', 1)->assertJsonPath('tasks.0.overdue', true)->assertJsonPath('tasks.1.blocked_by', 1);
        $this->getJson("/api/v1/projects/$project?user_id={$stranger->id}", $h)->assertNotFound();

        $this->postJson("/api/v1/projects/tasks/$design/move", ['user_id' => $member->id, 'status' => 'done', 'position' => 0], $h)->assertOk();
        $this->postJson("/api/v1/projects/tasks/$launch/move", ['user_id' => $member->id, 'status' => 'done', 'position' => 0], $h)->assertOk();
        $this->getJson("/api/v1/projects/$project/report?user_id={$holder->id}", $h)->assertJsonPath('progress_percent', 67)->assertJsonPath('completed_last_7_days', 2);
    }

    public function test_comments_and_attachments_stay_in_the_workspace(): void
    {
        Storage::fake('local');
        [$holder, $member] = $this->team();
        $h = $this->headers();
        $task = $this->postJson('/api/v1/projects/tasks', ['user_id' => $member->id, 'title' => 'عقد المورد'], $h)->json('task.id');
        $this->postJson("/api/v1/projects/tasks/$task/comments", ['user_id' => $holder->id, 'body' => 'راجعه قبل الخميس'], $h)->assertCreated();
        $this->assertSame(1, NajemNotification::query()->where('user_id', $member->id)->where('kind', 'task.comment')->count());

        $id = $this->post("/api/v1/projects/tasks/$task/attachments", ['user_id' => $member->id, 'file' => UploadedFile::fake()->create('عقد.pdf', 30, 'application/pdf')], $h)
            ->assertCreated()->json('attachments.0.id');
        $this->get("/api/v1/projects/attachments/$id?user_id={$holder->id}", $h)->assertOk();
        $this->getJson("/api/v1/projects/attachments/$id?user_id={$this->holder()->id}", $h)->assertNotFound();
    }

    public function test_agents_create_and_report_tasks_by_role(): void
    {
        [$holder, $member] = $this->team();
        $tools = NajemTools::for($holder->id, 'أنشئ مهمة لمراجعة العقد');
        $names = array_column($tools->definitions(), 'name');
        $this->assertContains('task_create', $names);
        $this->assertNotContains('booking_create', $names);

        $made = $tools->call('task_create', ['title' => 'مراجعة العقد', 'assignee_id' => (string) $member->id, 'due_date' => '2026-12-01']);
        $this->assertArrayHasKey('task_id', $made);
        $report = NajemTools::for($member->id, 'ما المهام المتأخرة؟')->call('project_report', []);
        $this->assertSame('مراجعة العقد', $report['overdue'][0]['title']);
        $this->assertSame('bad_input', $tools->call('task_create', ['title' => 'x', 'due_date' => '31/12/2026'])['error']);
    }

    public function test_free_times_respect_hours_notice_buffers_and_time_zone(): void
    {
        $holder = $this->holder();
        $h = $this->headers();
        $type = $this->postJson('/api/v1/bookings/types', ['user_id' => $holder->id, 'title' => 'استشارة', 'duration_minutes' => 60, 'buffer_after' => 30, 'min_notice_minutes' => 120], $h)
            ->assertCreated()->json();
        $this->assertSame('Asia/Dubai', $type['timezone']);

        // Monday in Dubai, 09:00-17:00: eight one-hour starts; 09:00 Dubai is 05:00 UTC.
        $slots = $this->getJson("/api/v1/bookings/types/{$type['uuid']}/slots?user_id={$holder->id}&from=2026-12-14&days=1", $h)->json('slots');
        $this->assertCount(8, $slots);
        $this->assertSame('2026-12-14T05:00:00Z', $slots[0]['start']);
        $this->assertSame('2026-12-14 09:00', $slots[0]['local']);

        // Saturday is closed by default.
        $this->assertCount(0, $this->getJson("/api/v1/bookings/types/{$type['uuid']}/slots?user_id={$holder->id}&from=2026-12-19&days=1", $h)->json('slots'));

        $this->postJson('/api/v1/bookings', ['user_id' => $holder->id, 'type' => $type['uuid'], 'start' => '2026-12-14T06:00:00Z', 'name' => 'سالم'], $h)->assertCreated();
        $after = array_column($this->getJson("/api/v1/bookings/types/{$type['uuid']}/slots?user_id={$holder->id}&from=2026-12-14&days=1", $h)->json('slots'), 'local');
        // 10:00 is taken, and 11:00 falls in the 30-minute buffer after it.
        $this->assertNotContains('2026-12-14 10:00', $after);
        $this->assertNotContains('2026-12-14 11:00', $after);
        $this->assertContains('2026-12-14 12:00', $after);
    }

    public function test_the_public_page_books_once_and_the_guest_link_moves_and_cancels(): void
    {
        $holder = $this->holder();
        $h = $this->headers();
        $type = $this->postJson('/api/v1/bookings/types', ['user_id' => $holder->id, 'title' => 'Intro call', 'duration_minutes' => 30, 'location' => 'https://meet.example.test/x'], $h)->json();
        $page = $this->getJson("/api/v1/book/{$type['slug']}?from=2026-12-15&days=1", $h)->assertOk();
        $this->assertArrayNotHasKey('location', $page->json('type'));
        $start = $page->json('slots.0.start');

        $made = $this->postJson("/api/v1/book/{$type['slug']}", ['start' => $start, 'name' => 'Guest', 'email' => 'guest@example.test'], $h)->assertCreated()->json();
        $this->assertSame('https://meet.example.test/x', $made['location']);
        $this->postJson("/api/v1/book/{$type['slug']}", ['start' => $start, 'name' => 'Other', 'email' => 'other@example.test'], $h)->assertStatus(409)->assertJsonPath('code', 'slot_taken');
        $this->postJson("/api/v1/book/{$type['slug']}", ['start' => '2026-12-15T05:10:00Z', 'name' => 'Odd', 'email' => 'odd@example.test'], $h)->assertStatus(409);
        $this->assertSame(1, NajemNotification::query()->where('user_id', $holder->id)->where('kind', 'booking.created')->count());

        $token = $made['manage_token'];
        $later = $this->getJson("/api/v1/book/manage/$token", $h)->assertOk()->json('slots.3.start');
        $this->postJson("/api/v1/book/manage/$token/reschedule", ['start' => $later], $h)->assertOk()->assertJsonPath('start', $later);
        // The first time is free again.
        $this->postJson("/api/v1/book/{$type['slug']}", ['start' => $start, 'name' => 'Other', 'email' => 'other@example.test'], $h)->assertCreated();
        $this->postJson("/api/v1/book/manage/$token/cancel", ['reason' => 'سفر'], $h)->assertOk()->assertJsonPath('status', 'cancelled');
        $this->assertSame(1, Booking::query()->where('status', 'confirmed')->count());
        $this->getJson('/api/v1/book/manage/'.str_repeat('a', 40), $h)->assertNotFound();
    }

    public function test_scheduling_agent_books_only_free_times(): void
    {
        $holder = $this->holder();
        $type = $this->postJson('/api/v1/bookings/types', ['user_id' => $holder->id, 'title' => 'زيارة', 'duration_minutes' => 45], $this->headers())->json('uuid');
        $tools = NajemTools::for($holder->id, 'احجز موعد لسالم غداً');
        $free = $tools->call('booking_free_times', ['type_id' => $type, 'from' => '2026-12-15', 'days' => 1]);
        $booked = $tools->call('booking_create', ['type_id' => $type, 'start' => $free['slots'][0]['start'], 'name' => 'سالم']);
        $this->assertSame('2026-12-15 09:00', $booked['local']);
        $this->assertSame('slot_taken', $tools->call('booking_create', ['type_id' => $type, 'start' => $free['slots'][0]['start'], 'name' => 'آخر'])['error']);
        $this->assertSame('cancelled', $tools->call('booking_change', ['booking_id' => $booked['booking_id'], 'action' => 'cancel'])['status']);
    }
}
