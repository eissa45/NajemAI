<?php

namespace Tests\Feature;

use App\Jobs\SendClosingReminder;
use App\Mail\NajemMail;
use App\Models\ClosingReminder;
use App\Models\FoodicsConnection;
use App\Models\NajemNotification;
use App\Models\User;
use App\Services\ClosingReminders;
use App\Services\DailyClosings;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Queue;
use Tests\TestCase;

class ClosingReminderTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        // 11:00 on Monday 14 December in the UAE.
        CarbonImmutable::setTestNow(CarbonImmutable::parse('2026-12-14 07:00', 'UTC'));
    }

    protected function tearDown(): void
    {
        CarbonImmutable::setTestNow();
        parent::tearDown();
    }

    public function test_the_owner_turns_it_on_and_the_morning_run_queues_only_them(): void
    {
        Queue::fake();
        [$on, $off] = User::factory()->count(2)->create();
        $this->getJson('/api/v1/account/closings?user_id='.$on->id)->assertOk()->assertJsonPath('reminder', false);
        $this->putJson('/api/v1/account/closings/reminder', ['user_id' => $on->id, 'enabled' => true])->assertOk()->assertJsonPath('reminder', true);
        ClosingReminder::query()->create(['user_id' => $off->id, 'enabled' => false]);

        Artisan::call('najem:closing-reminders');
        Queue::assertPushed(SendClosingReminder::class, 1);
        Queue::assertPushed(SendClosingReminder::class, fn (SendClosingReminder $job) => $job->userId === $on->id);
    }

    public function test_a_missing_yesterday_sends_one_email_and_one_bell_note_naming_the_open_days(): void
    {
        Mail::fake();
        $owner = User::factory()->create(['email' => 'owner@laloca.test']);
        app(ClosingReminders::class)->set($owner, true);
        $closings = app(DailyClosings::class);
        foreach (['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11'] as $day) {
            $closings->record($owner, CarbonImmutable::parse($day), ['total' => 105000]);
        }

        $this->assertTrue(app(ClosingReminders::class)->remind($owner));

        Mail::assertSent(NajemMail::class, function (NajemMail $mail) {
            $this->assertTrue($mail->hasTo('owner@laloca.test'));
            $this->assertSame('لم يُسجَّل إقفال يوم 2026-12-13', $mail->mailSubject);
            $this->assertStringContainsString('2026-12-12، 2026-12-13', $mail->resultText);
            $this->assertStringNotContainsString('2026-12-11', $mail->resultText);
            $this->assertStringEndsWith('/ar/daily-closing', $mail->button['url']);

            return true;
        });
        $this->assertSame(1, NajemNotification::query()->where('user_id', $owner->id)->where('kind', 'closing.missing')->count());

        // A retried job, or a second run the same morning, sends nothing more.
        (new SendClosingReminder($owner->id))->handle(app(ClosingReminders::class));
        Mail::assertSentCount(1);
    }

    public function test_nothing_is_sent_when_yesterday_is_closed_off_or_foodics_is_linked(): void
    {
        Mail::fake();
        $reminders = app(ClosingReminders::class);

        $closed = User::factory()->create();
        $reminders->set($closed, true);
        app(DailyClosings::class)->record($closed, CarbonImmutable::parse('2026-12-13'), ['total' => 105000]);
        $this->assertFalse($reminders->remind($closed));

        $off = User::factory()->create();
        $this->assertFalse($reminders->remind($off));

        $linked = User::factory()->create();
        $reminders->set($linked, true);
        FoodicsConnection::query()->create(['user_id' => $linked->id, 'access_token' => 't']);
        $this->assertFalse($reminders->remind($linked));

        Mail::assertNothingSent();
    }

    public function test_a_failed_email_frees_the_day_for_the_retry(): void
    {
        $owner = User::factory()->create();
        app(ClosingReminders::class)->set($owner, true);
        Mail::shouldReceive('to')->once()->andThrow(new \RuntimeException('smtp down'));
        try {
            app(ClosingReminders::class)->remind($owner);
            $this->fail('expected the send to fail');
        } catch (\RuntimeException) {
        }
        $this->assertNull(ClosingReminder::query()->where('user_id', $owner->id)->value('last_reminded_for'));
    }
}
