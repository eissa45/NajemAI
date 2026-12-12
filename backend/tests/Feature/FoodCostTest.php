<?php

namespace Tests\Feature;

use App\Jobs\SendFoodCostAlert;
use App\Mail\NajemMail;
use App\Models\NajemNotification;
use App\Services\FoodCostAlerts;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Queue;
use App\Models\PurchaseInvoice;
use App\Models\User;
use App\Services\DailyClosings;
use App\Services\FoodCost;
use App\Services\Reports\WeeklyReportService;
use App\Services\Tools\NajemTools;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Mail;
use Tests\Feature\Concerns\WorkspaceFixtures;
use Tests\TestCase;

class FoodCostTest extends TestCase
{
    use RefreshDatabase, WorkspaceFixtures;

    protected function setUp(): void
    {
        parent::setUp();
        CarbonImmutable::setTestNow(CarbonImmutable::parse('2026-12-14 10:00', 'Asia/Dubai'));
    }

    protected function tearDown(): void
    {
        CarbonImmutable::setTestNow();
        parent::tearDown();
    }

    private function invoice(User $by, string $supplier, float $subtotal, string $date, int $branch = 0, string $status = PurchaseInvoice::STATUS_POSTED): PurchaseInvoice
    {
        static $n = 0;
        $n++;

        return PurchaseInvoice::query()->forceCreate([
            'user_id' => $by->id, 'reference' => sprintf('NJM-20261214-%06d', $n), 'invoice_number' => uniqid(), 'supplier_name' => $supplier,
            'supplier_trn' => '100123456789012', 'invoice_date' => $date, 'currency' => 'AED',
            'subtotal' => $subtotal, 'vat_total' => round($subtotal * 0.05, 2), 'grand_total' => round($subtotal * 1.05, 2),
            'status' => $status, 'threshold_aed' => 10000, 'decision' => 'auto', 'ledger_entries' => [], 'branch_id' => $branch,
        ]);
    }

    public function test_food_cost_is_purchases_over_sales_without_branches_and_left_out_suppliers(): void
    {
        $owner = User::factory()->create();
        app(DailyClosings::class)->record($owner, CarbonImmutable::parse('2026-12-08'), ['total' => 1050000]); // 10,000.00 before VAT
        $this->invoice($owner, 'Al Rawabi Dairy', 2000, '2026-12-08');
        $this->invoice($owner, 'Bean Roasters', 1500, '2026-12-09');
        $this->invoice($owner, 'Mall Landlord', 8000, '2026-12-10');
        $this->invoice($owner, 'Cups & Co', 999, '2026-12-11', status: PurchaseInvoice::STATUS_PENDING_APPROVAL);

        $food = app(FoodCost::class);
        $week = [CarbonImmutable::parse('2026-12-07'), CarbonImmutable::parse('2026-12-13')];
        $this->assertSame(115.0, $food->compute($owner, ...$week)['percent']);

        $food->setSupplier($owner, ' mall  landlord ', false);
        $r = $food->compute($owner, ...$week);
        $this->assertSame(35.0, $r['percent']);
        $this->assertSame(800000, $r['excluded_fils']);
        $this->assertFalse(collect($r['suppliers'])->firstWhere('name', 'Mall Landlord')['counted']);
        $this->assertSame([], $r['branches']);
    }

    public function test_per_branch_food_cost_uses_the_invoice_branch_or_the_senders_single_cashier_branch(): void
    {
        CarbonImmutable::setTestNow(CarbonImmutable::parse('2026-12-01 09:00', 'Asia/Dubai'));
        [$holder, $cashier] = $this->team();
        $marina = $this->postJson('/api/v1/account/branches', ['user_id' => $holder->id, 'name' => 'فرع المرسى'], $this->headers())->json('branches.0.id');
        $mall = $this->postJson('/api/v1/account/branches', ['user_id' => $holder->id, 'name' => 'فرع المول'], $this->headers())->json('branches.1.id');
        $this->putJson("/api/v1/account/branches/$marina", ['user_id' => $holder->id, 'cashier_ids' => [$cashier->id]], $this->headers())->assertOk();
        CarbonImmutable::setTestNow(CarbonImmutable::parse('2026-12-14 10:00', 'Asia/Dubai'));

        $closings = app(DailyClosings::class);
        $closings->record($holder, CarbonImmutable::parse('2026-12-08'), ['total' => 420000], $marina);  // 4,000 before VAT
        $closings->record($holder, CarbonImmutable::parse('2026-12-08'), ['total' => 630000], $mall);    // 6,000 before VAT
        $this->invoice($cashier, 'Dairy', 1200, '2026-12-08');               // no branch set: the cashier's branch
        $this->invoice($holder, 'Beans', 1800, '2026-12-09', $mall);        // set on the invoice
        $loose = $this->invoice($holder, 'Syrups', 500, '2026-12-10');      // the holder sent it: no branch

        $r = app(FoodCost::class)->compute($holder, CarbonImmutable::parse('2026-12-07'), CarbonImmutable::parse('2026-12-13'));
        $this->assertSame(35.0, $r['percent']);
        $this->assertSame([30.0, 30.0], array_column($r['branches'], 'percent'));
        $this->assertSame(50000, $r['unassigned_cogs_fils']);
        $this->assertSame([$loose->reference], array_column($r['invoices_without_branch'], 'reference'));

        // The holder sets the loose invoice's branch from the page.
        $this->putJson("/api/v1/account/food-cost/invoices/{$loose->reference}/branch", ['user_id' => $holder->id, 'branch_id' => $mall], $this->headers())->assertOk();
        $this->getJson("/api/v1/account/food-cost?user_id={$holder->id}&from=2026-12-07&to=2026-12-13", $this->headers())
            ->assertOk()->assertJsonPath('branches.1.percent', 38.3)->assertJsonPath('unassigned_cogs', 0);

        // The cashier sees their branch only and cannot change the settings.
        $mine = app(FoodCost::class)->compute($cashier, CarbonImmutable::parse('2026-12-07'), CarbonImmutable::parse('2026-12-13'));
        $this->assertSame(120000, $mine['cogs_fils']);
        $this->assertSame(['Dairy'], array_column($mine['suppliers'], 'name'));
        $this->putJson('/api/v1/account/food-cost/supplier', ['user_id' => $cashier->id, 'supplier' => 'Dairy', 'counted' => false], $this->headers())->assertStatus(422);
        $this->putJson("/api/v1/account/food-cost/invoices/{$loose->reference}/branch", ['user_id' => $cashier->id, 'branch_id' => $marina], $this->headers())->assertStatus(422);
    }

    public function test_another_account_cannot_set_the_branch_of_an_invoice(): void
    {
        $owner = User::factory()->create();
        $other = User::factory()->create();
        $invoice = $this->invoice($owner, 'Dairy', 100, '2026-12-08');
        $this->putJson("/api/v1/account/food-cost/invoices/{$invoice->reference}/branch", ['user_id' => $other->id, 'branch_id' => 0], $this->headers())->assertStatus(422);
    }

    public function test_the_chat_tool_and_the_weekly_report_give_the_food_cost(): void
    {
        Mail::fake();
        $owner = User::factory()->create();
        $closings = app(DailyClosings::class);
        $closings->record($owner, CarbonImmutable::parse('2026-12-08'), ['total' => 1050000]);
        $closings->record($owner, CarbonImmutable::parse('2026-12-01'), ['total' => 1050000]);
        $this->invoice($owner, 'Dairy', 3200, '2026-12-08');
        $this->invoice($owner, 'Dairy', 3000, '2026-12-02');

        $tools = NajemTools::for($owner->id)->asOf('2026-12-14');
        $this->assertContains('my_food_cost', array_column($tools->definitions(), 'name'));
        $r = $tools->call('my_food_cost', ['from' => '2026-12-07', 'to' => '2026-12-13']);
        $this->assertSame(32.0, $r['food_cost_percent']);
        $this->assertSame('3200.00', $r['purchases_before_vat_aed']);

        app(WeeklyReportService::class)->send($owner, CarbonImmutable::parse('2026-12-07', 'Asia/Dubai'));
        Mail::assertSent(NajemMail::class, function (NajemMail $mail) {
            $this->assertStringContainsString('## تكلفة الطعام', $mail->resultText);
            $this->assertStringContainsString('| **الإجمالي** | 3,200.00 درهم | 10,000.00 درهم | **32.0%** |', $mail->resultText);
            $this->assertStringContainsString('الأسبوع السابق: 30.0% (ارتفعت 2.0 نقطة).', $mail->resultText);

            return true;
        });
    }

    public function test_the_holder_sets_a_target_and_over_target_branches_are_marked(): void
    {
        $owner = User::factory()->create();
        app(DailyClosings::class)->record($owner, CarbonImmutable::parse('2026-12-08'), ['total' => 1050000]);
        $this->invoice($owner, 'Dairy', 3500, '2026-12-08');
        $week = ['from' => '2026-12-07', 'to' => '2026-12-13'];

        $this->putJson('/api/v1/account/food-cost/target', ['user_id' => $owner->id, 'target' => 150], $this->headers())->assertStatus(422);
        $this->putJson('/api/v1/account/food-cost/target', ['user_id' => $owner->id, 'target' => 32], $this->headers())->assertOk();
        $this->getJson("/api/v1/account/food-cost?user_id={$owner->id}&from={$week['from']}&to={$week['to']}", $this->headers())
            ->assertOk()->assertJsonPath('target', 32)->assertJsonPath('over', true)->assertJsonPath('percent', 35);

        $r = NajemTools::for($owner->id)->asOf('2026-12-14')->call('my_food_cost', $week);
        $this->assertTrue($r['over_target']);
        $this->assertSame(32.0, $r['target_percent']);

        $this->putJson('/api/v1/account/food-cost/target', ['user_id' => $owner->id, 'target' => null], $this->headers())->assertOk();
        $this->assertNull(app(FoodCost::class)->target($owner));
    }

    public function test_the_monday_alert_names_the_branches_over_target_once_a_week(): void
    {
        Mail::fake();
        CarbonImmutable::setTestNow(CarbonImmutable::parse('2026-12-01 09:00', 'Asia/Dubai'));
        [$holder] = $this->team();
        $marina = $this->postJson('/api/v1/account/branches', ['user_id' => $holder->id, 'name' => 'فرع المرسى'], $this->headers())->json('branches.0.id');
        $mall = $this->postJson('/api/v1/account/branches', ['user_id' => $holder->id, 'name' => 'فرع المول'], $this->headers())->json('branches.1.id');
        CarbonImmutable::setTestNow(CarbonImmutable::parse('2026-12-14 09:30', 'Asia/Dubai'));
        $closings = app(DailyClosings::class);
        $closings->record($holder, CarbonImmutable::parse('2026-12-08'), ['total' => 420000], $marina);
        $closings->record($holder, CarbonImmutable::parse('2026-12-08'), ['total' => 630000], $mall);
        $this->invoice($holder, 'Dairy', 1600, '2026-12-08', $marina);   // 40%
        $this->invoice($holder, 'Beans', 1500, '2026-12-09', $mall);     // 25%
        app(FoodCost::class)->setTarget($holder, 32);

        Queue::fake();
        Artisan::call('najem:food-cost-alerts');
        Queue::assertPushed(SendFoodCostAlert::class, fn (SendFoodCostAlert $job) => $job->accountId === $holder->id && $job->weekStart === '2026-12-07');

        $alerts = app(FoodCostAlerts::class);
        $this->assertTrue($alerts->alert($holder, CarbonImmutable::parse('2026-12-07', 'Asia/Dubai')));
        Mail::assertSent(NajemMail::class, function (NajemMail $mail) {
            $this->assertStringContainsString('تكلفة الطعام فوق الهدف (32.0%)', $mail->mailSubject);
            $this->assertStringContainsString('| فرع المرسى | 1,600.00 درهم | 4,000.00 درهم | **40.0%** |', $mail->resultText);
            $this->assertStringNotContainsString('| فرع المول', $mail->resultText);

            return true;
        });
        $this->assertSame(1, NajemNotification::query()->where('kind', 'food_cost.over')->count());

        // Once a week; and no alert when nothing is over.
        $this->assertFalse($alerts->alert($holder, CarbonImmutable::parse('2026-12-07', 'Asia/Dubai')));
        app(FoodCost::class)->setTarget($holder, 45);
        $this->assertFalse($alerts->alert($holder, CarbonImmutable::parse('2026-11-30', 'Asia/Dubai')));
        Mail::assertSentCount(1);
    }

    public function test_the_alert_runs_on_monday_morning_uae_time(): void
    {
        $event = collect(app(\Illuminate\Console\Scheduling\Schedule::class)->events())
            ->first(fn ($e) => str_contains((string) $e->command, 'najem:food-cost-alerts'));
        $this->assertNotNull($event);
        $this->assertSame('30 5 * * 1', $event->expression);
        $this->assertSame('UTC', (string) $event->timezone);
    }

    public function test_an_undated_invoice_counts_on_the_uae_day_it_was_recorded(): void
    {
        $owner = User::factory()->create();
        app(DailyClosings::class)->record($owner, CarbonImmutable::parse('2026-12-08'), ['total' => 1050000]);
        // 23:30 UTC on 7 Dec is 03:30 on 8 Dec in the UAE: inside the 8th, not the 7th.
        $late = $this->invoice($owner, 'Night Bakery', 1000, '2026-12-08');
        $late->forceFill(['invoice_date' => null, 'created_at' => '2026-12-07 23:30:00'])->save();
        // 21:00 UTC on 8 Dec is 01:00 on 9 Dec in the UAE: outside the 8th.
        $next = $this->invoice($owner, 'Morning Dairy', 500, '2026-12-08');
        $next->forceFill(['invoice_date' => null, 'created_at' => '2026-12-08 21:00:00'])->save();

        $day = CarbonImmutable::parse('2026-12-08', 'Asia/Dubai');
        $r = app(FoodCost::class)->compute($owner, $day, $day);
        $this->assertSame(100000, $r['cogs_fils']);
        $this->assertSame(['Night Bakery'], array_column($r['suppliers'], 'name'));

        // The same in a UTC-built period, as the chat tool passes.
        $this->assertSame(100000, app(FoodCost::class)->compute($owner, CarbonImmutable::parse('2026-12-08'), CarbonImmutable::parse('2026-12-08'))['cogs_fils']);
    }

    public function test_a_cashier_sees_only_their_branches_purchases_in_chat_and_the_weekly_report(): void
    {
        Mail::fake();
        CarbonImmutable::setTestNow(CarbonImmutable::parse('2026-12-01 09:00', 'Asia/Dubai'));
        [$holder, $cashier] = $this->team();
        $marina = $this->postJson('/api/v1/account/branches', ['user_id' => $holder->id, 'name' => 'فرع المرسى'], $this->headers())->json('branches.0.id');
        $mall = $this->postJson('/api/v1/account/branches', ['user_id' => $holder->id, 'name' => 'فرع المول'], $this->headers())->json('branches.1.id');
        $this->putJson("/api/v1/account/branches/$marina", ['user_id' => $holder->id, 'cashier_ids' => [$cashier->id]], $this->headers())->assertOk();
        CarbonImmutable::setTestNow(CarbonImmutable::parse('2026-12-14 10:00', 'Asia/Dubai'));
        app(DailyClosings::class)->record($holder, CarbonImmutable::parse('2026-12-08'), ['total' => 420000], $marina);

        $this->invoice($cashier, 'Dairy', 1000, '2026-12-08');                 // sent by the cashier
        $this->invoice($holder, 'Bakery', 300, '2026-12-09', $marina);        // the holder, for the cashier's branch
        $this->invoice($holder, 'Mall Rent', 9000, '2026-12-10', $mall);       // another branch
        $this->invoice($holder, 'Head Office IT', 700, '2026-12-10');          // no branch

        $sum = fn (array $r) => array_sum(array_map(fn ($s) => $s['count'], $r['by_status']));
        $mine = NajemTools::for($cashier->id)->asOf('2026-12-14')->call('my_purchase_invoices', ['from' => '2026-12-01', 'to' => '2026-12-31']);
        $this->assertSame(2, $sum($mine));
        $this->assertSame('1300.00', $mine['by_status'][PurchaseInvoice::STATUS_POSTED]['before_vat_aed']);
        $this->assertStringContainsString('own branches', $mine['note']);
        $all = NajemTools::for($holder->id)->asOf('2026-12-14')->call('my_purchase_invoices', ['from' => '2026-12-01', 'to' => '2026-12-31']);
        $this->assertSame(4, $sum($all));

        app(WeeklyReportService::class)->send($cashier, CarbonImmutable::parse('2026-12-07', 'Asia/Dubai'));
        app(WeeklyReportService::class)->send($holder, CarbonImmutable::parse('2026-12-07', 'Asia/Dubai'));
        $mails = [];
        Mail::assertSent(NajemMail::class, function (NajemMail $mail) use (&$mails) {
            $mails[] = $mail->resultText;

            return true;
        });
        [$forCashier, $forHolder] = $mails;
        $this->assertStringContainsString('Dairy', $forCashier);
        $this->assertStringNotContainsString('Mall Rent', $forCashier);
        $this->assertStringNotContainsString('Head Office IT', $forCashier);
        $this->assertStringNotContainsString('ضريبة القيمة المضافة لهذا الأسبوع', $forCashier);
        $this->assertStringContainsString('Mall Rent', $forHolder);
        $this->assertStringContainsString('ضريبة القيمة المضافة لهذا الأسبوع', $forHolder);
    }
}
