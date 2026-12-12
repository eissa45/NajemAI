<?php

namespace Tests\Feature;

use App\Mail\NajemMail;
use App\Models\BusinessBranch;
use App\Models\DailyClosing;
use App\Models\User;
use App\Services\DailyClosings;
use App\Services\Reports\WeeklyReportService;
use App\Services\Tools\NajemTools;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Mail;
use Tests\Feature\Concerns\WorkspaceFixtures;
use Tests\TestCase;

class BranchClosingTest extends TestCase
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

    /** A holder with two branches, made a week ago, and a member who is cashier of the first. */
    private function setup2(): array
    {
        CarbonImmutable::setTestNow(CarbonImmutable::parse('2026-12-07 09:00', 'Asia/Dubai'));
        [$holder, $cashier] = $this->team();
        $marina = $this->postJson('/api/v1/account/branches', ['user_id' => $holder->id, 'name' => 'فرع المرسى'], $this->headers())->assertCreated()->json('branches.0.id');
        $mall = $this->postJson('/api/v1/account/branches', ['user_id' => $holder->id, 'name' => 'فرع المول'], $this->headers())->assertCreated()->json('branches.1.id');
        $this->putJson("/api/v1/account/branches/$marina", ['user_id' => $holder->id, 'cashier_ids' => [$cashier->id]], $this->headers())
            ->assertOk()->assertJsonPath('branches.0.cashier_ids', [$cashier->id]);
        CarbonImmutable::setTestNow(CarbonImmutable::parse('2026-12-14 10:00', 'Asia/Dubai'));

        return [$holder, $cashier, $marina, $mall];
    }

    public function test_only_the_holder_manages_branches_and_cashiers_must_be_team_members(): void
    {
        [$holder, $cashier, $marina] = $this->setup2();
        $outsider = User::factory()->create();

        $this->postJson('/api/v1/account/branches', ['user_id' => $cashier->id, 'name' => 'x'], $this->headers())->assertForbidden();
        // Someone outside the team is never made a cashier.
        $this->putJson("/api/v1/account/branches/$marina", ['user_id' => $holder->id, 'cashier_ids' => [$cashier->id, $outsider->id]], $this->headers())
            ->assertOk()->assertJsonPath('branches.0.cashier_ids', [$cashier->id]);
        $this->postJson('/api/v1/account/branches', ['user_id' => $holder->id, 'name' => 'فرع المرسى'], $this->headers())->assertStatus(422);
        // Another account cannot touch the holder's branch.
        $this->putJson("/api/v1/account/branches/$marina", ['user_id' => $outsider->id, 'name' => 'mine'], $this->headers())->assertNotFound();
        // The cashier sees their branch only, with no member list.
        $this->getJson('/api/v1/account/branches?user_id='.$cashier->id, $this->headers())
            ->assertOk()->assertJsonPath('is_holder', false)->assertJsonCount(1, 'branches')->assertJsonCount(0, 'members');
    }

    public function test_each_branch_closes_its_own_day_and_a_cashier_only_their_branch(): void
    {
        [$holder, $cashier, $marina, $mall] = $this->setup2();
        $put = fn (User $u, array $body) => $this->putJson('/api/v1/account/closings', ['user_id' => $u->id, 'date' => '2026-12-13'] + $body, $this->headers());

        // The holder must pick a branch once there are two.
        $put($holder, ['total' => 2100])->assertStatus(422)->assertJsonPath('message', 'اختر الفرع: فرع المرسى، فرع المول.');
        $put($holder, ['total' => 2100, 'branch_id' => $mall])->assertOk();
        // The cashier's own branch is the default; another branch is refused.
        $put($cashier, ['total' => 4200])->assertOk()->assertJsonCount(1, 'days')->assertJsonPath('days.0.branch', 'فرع المرسى');
        $put($cashier, ['total' => 1, 'branch_id' => $mall])->assertStatus(422);
        $this->deleteJson("/api/v1/account/closings/2026-12-13?user_id={$cashier->id}&branch_id=$mall", [], $this->headers())->assertForbidden();

        $this->assertSame(2, DailyClosing::query()->whereDate('business_date', '2026-12-13')->count());
        $this->getJson('/api/v1/account/closings?user_id='.$holder->id, $this->headers())->assertJsonCount(2, 'days');
        $this->getJson('/api/v1/account/closings?user_id='.$cashier->id, $this->headers())->assertJsonCount(1, 'days');
    }

    public function test_summary_keeps_the_account_total_with_a_branch_breakdown_and_missing_days_per_branch(): void
    {
        [$holder, $cashier, $marina, $mall] = $this->setup2();
        $closings = app(DailyClosings::class);
        foreach (['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13'] as $day) {
            $closings->record($holder, CarbonImmutable::parse($day), ['total' => 105000], $marina);
        }
        $closings->record($holder, CarbonImmutable::parse('2026-12-13'), ['total' => 210000], $mall);

        $sum = $closings->summary($holder, CarbonImmutable::parse('2026-12-07'), CarbonImmutable::parse('2026-12-13'));
        $this->assertSame(900000, $sum['net_fils']);
        $this->assertCount(2, $sum['branches']);
        $this->assertSame([], $sum['branches'][0]['missing']);
        $this->assertCount(6, $sum['branches'][1]['missing']);
        $this->assertContains('2026-12-07 (فرع المول)', $sum['missing']);

        // The cashier reads their own branch only, and is not offered the account's VAT return.
        $mine = $closings->summary($cashier, CarbonImmutable::parse('2026-12-07'), CarbonImmutable::parse('2026-12-13'));
        $this->assertSame(700000, $mine['net_fils']);
        $names = array_column(NajemTools::for($cashier->id)->definitions(), 'name');
        $this->assertNotContains('vat_return_summary', $names);

        $vat = NajemTools::for($holder->id)->asOf('2026-12-14')->call('vat_return_summary', ['from' => '2026-12-07', 'to' => '2026-12-13']);
        $this->assertSame('450.00', $vat['output_vat_aed']);
        $this->assertSame(['فرع المرسى', 'فرع المول'], array_column($vat['sales_by_branch'], 'branch'));
    }

    public function test_the_chat_tool_asks_the_holder_for_the_branch_and_takes_the_cashiers_own(): void
    {
        [$holder, $cashier, $marina] = $this->setup2();

        $holderTools = NajemTools::for($holder->id)->asOf('2026-12-14')->heard('سجّل مبيعات أمس 4,200', 'سجّل مبيعات أمس 4,200');
        $asked = $holderTools->call('record_daily_closing', ['date' => '2026-12-13', 'total_with_vat' => 4200]);
        $this->assertStringContainsString('ask the person which branch', $asked['error']);
        $saved = $holderTools->call('record_daily_closing', ['date' => '2026-12-13', 'total_with_vat' => 4200, 'branch' => 'المول']);
        $this->assertSame('فرع المول', $saved['branch']);

        $cashierTools = NajemTools::for($cashier->id)->asOf('2026-12-14')->heard('سجّل مبيعات أمس 3,150', 'سجّل مبيعات أمس 3,150');
        $this->assertSame('فرع المرسى', $cashierTools->call('record_daily_closing', ['date' => '2026-12-13', 'total_with_vat' => 3150])['branch']);
        $refused = $cashierTools->call('record_daily_closing', ['date' => '2026-12-12', 'total_with_vat' => 3150, 'branch' => 'المول']);
        $this->assertArrayHasKey('error', $refused);
        // The replace-with-yes rule holds per branch.
        $again = $cashierTools->call('record_daily_closing', ['date' => '2026-12-13', 'total_with_vat' => 3150]);
        $this->assertStringContainsString('already has a closing', $again['error']);
    }

    public function test_removing_a_branch_archives_it_and_keeps_its_closings_in_the_totals(): void
    {
        [$holder, $cashier, $marina] = $this->setup2();
        app(DailyClosings::class)->record($holder, CarbonImmutable::parse('2026-12-13'), ['total' => 105000], $marina);

        $this->deleteJson("/api/v1/account/branches/$marina?user_id={$holder->id}", [], $this->headers())->assertOk()->assertJsonCount(1, 'branches');
        $this->assertNotNull(BusinessBranch::query()->find($marina)->archived_at);
        $this->assertSame(0, BusinessBranch::query()->find($marina)->cashiers()->count());
        $this->assertSame(1, DailyClosing::query()->count());

        $sum = app(DailyClosings::class)->summary($holder, CarbonImmutable::parse('2026-12-13'), CarbonImmutable::parse('2026-12-13'));
        $this->assertSame(100000, $sum['net_fils']);
        $this->assertSame('فرع المرسى (مؤرشف)', $sum['branches'][0]['name']);
        // The former cashier is now an ordinary member again.
        $this->assertNull(app(DailyClosings::class)->allowedBranchIds($cashier));
    }

    public function test_the_weekly_report_shows_sales_by_branch(): void
    {
        Mail::fake();
        [$holder, , $marina, $mall] = $this->setup2();
        $closings = app(DailyClosings::class);
        $closings->record($holder, CarbonImmutable::parse('2026-12-08'), ['total' => 105000, 'orders' => 40], $marina);
        $closings->record($holder, CarbonImmutable::parse('2026-12-08'), ['total' => 210000, 'orders' => 60], $mall);

        app(WeeklyReportService::class)->send($holder, CarbonImmutable::parse('2026-12-07', 'Asia/Dubai'));

        Mail::assertSent(NajemMail::class, function (NajemMail $mail) {
            $this->assertStringContainsString('### حسب الفرع', $mail->resultText);
            $this->assertStringContainsString('| فرع المرسى | 40 | 1,000.00 درهم | 50.00 درهم | 1,050.00 درهم |', $mail->resultText);
            $this->assertStringContainsString('| فرع المول | 60 | 2,000.00 درهم |', $mail->resultText);
            $this->assertStringContainsString('2026-12-07 (فرع المرسى)', $mail->resultText);

            return true;
        });
    }

    public function test_a_cashier_who_leaves_the_team_is_released_and_the_branch_stays_editable(): void
    {
        [$holder, $cashier, $marina] = $this->setup2();
        $row = \Illuminate\Support\Facades\DB::table(\App\Services\PlanLimits::TEAM_TABLE)->where('owner_id', $holder->id)->value('id');
        $this->deleteJson("/api/v1/account/team/$row", ['user_id' => $holder->id], $this->headers())->assertOk();

        // The page no longer lists the former member as cashier, and the row is gone.
        $this->getJson('/api/v1/account/branches?user_id='.$holder->id, $this->headers())
            ->assertOk()->assertJsonPath('branches.0.cashier_ids', [])->assertJsonCount(0, 'members');
        $this->assertSame(0, BusinessBranch::query()->find($marina)->cashiers()->count());
        // A list still carrying the former member (an open page) saves, without them.
        $this->putJson("/api/v1/account/branches/$marina", ['user_id' => $holder->id, 'cashier_ids' => [$cashier->id]], $this->headers())
            ->assertOk()->assertJsonPath('branches.0.cashier_ids', []);
    }
}
