<?php

namespace Tests\Feature;

use App\Jobs\SendWeeklyReport;
use App\Mail\NajemMail;
use App\Models\FoodicsConnection;
use App\Models\FoodicsDailySale;
use App\Models\PurchaseInvoice;
use App\Models\User;
use App\Models\WeeklyReport;
use App\Services\Reports\WeeklyReportService;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Queue;
use Tests\TestCase;

class WeeklyReportTest extends TestCase
{
    use RefreshDatabase;

    protected function tearDown(): void
    {
        CarbonImmutable::setTestNow();
        parent::tearDown();
    }

    private function invoice(User $user, string $supplier, float $subtotal, string $date, string $status = PurchaseInvoice::STATUS_POSTED): void
    {
        PurchaseInvoice::query()->forceCreate([
            'user_id' => $user->id, 'reference' => 'NJM-'.uniqid(), 'invoice_number' => uniqid(), 'supplier_name' => $supplier,
            'supplier_trn' => '100123456789012', 'invoice_date' => $date, 'currency' => 'AED',
            'subtotal' => $subtotal, 'vat_total' => round($subtotal * 0.05, 2), 'grand_total' => round($subtotal * 1.05, 2),
            'status' => $status, 'threshold_aed' => 10000, 'decision' => 'auto', 'ledger_entries' => [],
        ]);
    }

    /** Sales already read from Foodics after each day closed, so nothing is fetched. */
    private function sales(FoodicsConnection $connection, string $from, int $orders, int $netFils): void
    {
        $day = CarbonImmutable::parse($from);
        for ($i = 0; $i < 7; $i++, $day = $day->addDay()) {
            FoodicsDailySale::query()->create(['foodics_connection_id' => $connection->id, 'business_date' => $day->toDateString(),
                'orders' => $orders, 'net_fils' => $netFils, 'vat_fils' => intdiv($netFils, 20), 'total_fils' => $netFils + intdiv($netFils, 20),
                'synced_at' => $day->addDays(2)]);
        }
    }

    public function test_last_week_runs_monday_to_sunday_in_uae_time(): void
    {
        // Monday 14 Dec 2026, 01:00 in the UAE is still Sunday 13 Dec in UTC: last week is 7 to 13 Dec.
        $start = WeeklyReportService::lastWeekStart(CarbonImmutable::parse('2026-12-13 21:00', 'UTC'));
        $this->assertSame('2026-12-07', $start->toDateString());
        // On Sunday 13 Dec the week of 7 Dec is not over: the last full week is 30 Nov to 6 Dec.
        $this->assertSame('2026-11-30', WeeklyReportService::lastWeekStart(CarbonImmutable::parse('2026-12-13 12:00', 'Asia/Dubai'))->toDateString());
    }

    public function test_the_report_holds_sales_purchases_suppliers_and_the_vat_estimate(): void
    {
        CarbonImmutable::setTestNow('2026-12-15 08:00');
        Http::fake();
        Mail::fake();
        $owner = User::factory()->create(['email' => 'owner@laloca.test']);
        $connection = FoodicsConnection::query()->create(['user_id' => $owner->id, 'access_token' => 't']);
        $this->sales($connection, '2026-12-07', 100, 200000);   // this week: 700 orders, 14,000.00 before VAT
        $this->sales($connection, '2026-11-30', 80, 160000);    // week before: 560 orders
        $this->invoice($owner, 'Al Rawabi Dairy', 1000, '2026-12-08');
        $this->invoice($owner, 'Al Rawabi Dairy', 500, '2026-12-10');
        $this->invoice($owner, 'Bean Roasters', 2000, '2026-12-09');
        $this->invoice($owner, 'Cups & Co', 300, '2026-12-11', PurchaseInvoice::STATUS_PENDING_APPROVAL);
        $this->invoice($owner, 'Old Supplier', 999, '2026-12-01');           // another week
        $this->invoice(User::factory()->create(), 'Someone Else', 5000, '2026-12-09'); // another account

        $this->assertTrue(app(WeeklyReportService::class)->send($owner, CarbonImmutable::parse('2026-12-07', 'Asia/Dubai')));

        Mail::assertSent(NajemMail::class, function (NajemMail $mail) {
            $body = $mail->resultText;
            $this->assertTrue($mail->hasTo('owner@laloca.test'));
            $this->assertStringContainsString('2026-12-07', $mail->mailSubject);
            $this->assertStringContainsString('| الطلبات المغلقة | 700 | 560 | +25.0% |', $body);
            $this->assertStringContainsString('| المبيعات قبل الضريبة | 14,000.00 درهم | 11,200.00 درهم | +25.0% |', $body);
            $this->assertStringContainsString('| ضريبة المدخلات | 175.00 درهم |', $body);
            $this->assertStringContainsString('| فواتير مرحّلة | 3 |', $body);
            // Suppliers by total, highest first; the pending one is counted apart.
            $this->assertMatchesRegularExpression('/Bean Roasters.*Al Rawabi Dairy/s', $body);
            $this->assertStringContainsString('| Al Rawabi Dairy | 2 | 1,575.00 درهم |', $body);
            $this->assertStringContainsString('1 فاتورة بإجمالي 315.00 درهم', $body);
            // 700.00 output VAT − 175.00 input VAT.
            $this->assertStringContainsString('**525.00 درهم مستحقة**', $body);
            $this->assertStringNotContainsString('Someone Else', $body);
            $this->assertStringNotContainsString('Old Supplier', $body);

            return true;
        });
        Http::assertNothingSent();

        // The same week is not sent twice.
        $this->assertFalse(app(WeeklyReportService::class)->send($owner, CarbonImmutable::parse('2026-12-07', 'Asia/Dubai')));
        Mail::assertSentCount(1);
    }

    public function test_without_foodics_the_report_invites_the_link(): void
    {
        Mail::fake();
        $owner = User::factory()->create();
        app(WeeklyReportService::class)->send($owner, CarbonImmutable::parse('2026-12-07', 'Asia/Dubai'));

        Mail::assertSent(NajemMail::class, fn (NajemMail $mail) => str_contains($mail->resultText, 'اربط نظام نقاط البيع Foodics')
            && ! str_contains($mail->resultText, 'ضريبة القيمة المضافة لهذا الأسبوع'));
    }

    public function test_the_owner_turns_it_on_and_the_monday_run_queues_only_those_accounts(): void
    {
        Queue::fake();
        Mail::fake();
        [$on, $off] = User::factory()->count(2)->create();

        $this->getJson('/api/v1/account/connect/weekly-report?user_id='.$on->id)->assertOk()->assertJsonPath('enabled', false);
        $this->putJson('/api/v1/account/connect/weekly-report', ['user_id' => $on->id, 'enabled' => true])->assertOk()->assertJsonPath('enabled', true);
        WeeklyReport::query()->create(['user_id' => $off->id, 'enabled' => false]);

        CarbonImmutable::setTestNow('2026-12-14 05:00');
        Artisan::call('najem:weekly-reports');
        Queue::assertPushed(SendWeeklyReport::class, 1);
        Queue::assertPushed(SendWeeklyReport::class, fn (SendWeeklyReport $job) => $job->userId === $on->id && $job->weekStart === '2026-12-07');

        // A job for an account that turned it off since is a no-op.
        (new SendWeeklyReport($off->id, '2026-12-07'))->handle(app(WeeklyReportService::class));
        Mail::assertNothingSent();

        // "Send me a copy now" sends even when it is off, and does not mark the week as sent.
        $this->postJson('/api/v1/account/connect/weekly-report/send', ['user_id' => $off->id])->assertOk()->assertJsonPath('sent_to', $off->email);
        Mail::assertSentCount(1);
        $this->assertNull(WeeklyReport::query()->where('user_id', $off->id)->value('last_week_sent'));
    }

    public function test_a_retry_after_the_mail_went_out_sends_nothing_and_a_failed_mail_frees_the_week(): void
    {
        $owner = User::factory()->create();
        $week = CarbonImmutable::parse('2026-12-07', 'Asia/Dubai');

        // The mail host refuses: the week is given back, so the queued retry can send it.
        Mail::shouldReceive('to')->once()->andThrow(new \RuntimeException('smtp down'));
        try {
            app(WeeklyReportService::class)->send($owner, $week);
            $this->fail('expected the send to fail');
        } catch (\RuntimeException) {
        }
        $this->assertNull(WeeklyReport::query()->where('user_id', $owner->id)->value('last_week_sent'));

        // Back to the real mail manager, then a fake one.
        $this->app->forgetInstance('mail.manager');
        Mail::clearResolvedInstance('mail.manager');
        Mail::fake();
        $this->assertTrue(app(WeeklyReportService::class)->send($owner, $week));
        Mail::assertSentCount(1);

        // The job died after the mail went out, before it finished: the week is already claimed.
        WeeklyReport::query()->where('user_id', $owner->id)->update(['last_sent_at' => null]);
        (new SendWeeklyReport($owner->id, '2026-12-07'))->handle(app(WeeklyReportService::class));
        $this->assertFalse(app(WeeklyReportService::class)->send($owner, $week));
        Mail::assertSentCount(1);
    }

    public function test_send_now_is_limited_per_account_not_for_the_whole_site(): void
    {
        Mail::fake();
        [$a, $b] = User::factory()->count(2)->create();
        for ($i = 0; $i < 3; $i++) {
            $this->postJson('/api/v1/account/connect/weekly-report/send', ['user_id' => $a->id])->assertOk();
        }
        $this->postJson('/api/v1/account/connect/weekly-report/send', ['user_id' => $a->id])->assertStatus(429);
        $this->postJson('/api/v1/account/connect/weekly-report/send', ['user_id' => $b->id])->assertOk();
    }

    public function test_the_foodics_callback_is_limited_per_account(): void
    {
        [$a, $b] = User::factory()->count(2)->create();
        for ($i = 0; $i < 10; $i++) {
            $this->postJson('/api/v1/account/connect/foodics/callback', ['user_id' => $a->id, 'code' => 'c', 'state' => 'forged'])->assertStatus(422);
        }
        $this->postJson('/api/v1/account/connect/foodics/callback', ['user_id' => $a->id, 'code' => 'c', 'state' => 'forged'])->assertStatus(429);
        $this->postJson('/api/v1/account/connect/foodics/callback', ['user_id' => $b->id, 'code' => 'c', 'state' => 'forged'])->assertStatus(422);
    }
}
