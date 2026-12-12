<?php

namespace Tests\Feature;

use App\Mail\NajemMail;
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
}
