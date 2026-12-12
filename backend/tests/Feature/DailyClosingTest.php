<?php

namespace Tests\Feature;

use App\Mail\NajemMail;
use App\Models\DailyClosing;
use App\Models\FoodicsConnection;
use App\Models\User;
use App\Services\DailyClosings;
use App\Services\Reports\WeeklyReportService;
use App\Services\Tools\NajemTools;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Mail;
use Tests\TestCase;

class DailyClosingTest extends TestCase
{
    use RefreshDatabase;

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

    public function test_the_total_alone_takes_vat_at_five_percent_inside_it(): void
    {
        $closings = app(DailyClosings::class);
        $this->assertSame([400000, 20000, 420000], $closings->split(['total' => 420000]));
        $this->assertSame([400000, 20000, 420000], $closings->split(['total' => 420000, 'vat' => 20000]));
        $this->assertSame([400000, 20000, 420000], $closings->split(['net' => 400000]));
        $this->assertSame([9524, 476, 10000], $closings->split(['total' => 10000]));
        $this->expectExceptionMessage('أدخل إجمالي');
        $closings->split(['vat' => 100]);
    }

    public function test_a_vat_figure_far_from_five_percent_is_refused(): void
    {
        $closings = app(DailyClosings::class);
        // The rate «5» typed without its %, as on 2026-12-12 (8,000 with VAT 5): read as 5%.
        $this->assertSame([761905, 38095, 800000], $closings->split(['total' => 800000, 'vat' => 500]));
        $this->assertSame([400000, 20000, 420000], $closings->split(['net' => 400000, 'vat' => 500]));
        // On a day of about 105 dirhams, 5 dirhams is the 5% itself and stays as written.
        $this->assertSame([10000, 500, 10500], $closings->split(['total' => 10500, 'vat' => 500]));
        // Any other figure far below 5% is refused with what Najem would work out.
        try {
            $closings->split(['total' => 800000, 'vat' => 1000]);
            $this->fail('VAT of 10.00 on 8,000 was accepted');
        } catch (\InvalidArgumentException $e) {
            $this->assertStringContainsString('380.95', $e->getMessage());
        }
        // More VAT than 5% of the sales before VAT.
        $this->expectExceptionMessage('اترك خانة الضريبة فارغة');
        $closings->split(['total' => 800000, 'vat' => 80000]);
    }

    public function test_a_printed_vat_close_to_five_percent_is_kept(): void
    {
        $closings = app(DailyClosings::class);
        // A till's own rounding, a little either side of the exact 380.95.
        $this->assertSame([761905, 38095, 800000], $closings->split(['total' => 800000, 'vat' => 38095]));
        $this->assertSame([762000, 38000, 800000], $closings->split(['total' => 800000, 'vat' => 38000]));
        $this->assertSame([0, 0, 0], $closings->split(['total' => 0]));
    }

    public function test_the_owner_enters_replaces_lists_and_removes_a_day(): void
    {
        $owner = User::factory()->create();
        $this->putJson('/api/v1/account/closings', ['user_id' => $owner->id, 'date' => '2026-12-13', 'total' => 4200, 'orders' => 130, 'cash' => 1200, 'card' => 3000])
            ->assertOk()
            ->assertJsonPath('days.0.date', '2026-12-13')
            ->assertJsonPath('days.0.net', 4000)
            ->assertJsonPath('days.0.vat', 200)
            ->assertJsonPath('days.0.orders', 130);
        // Saving the same day again replaces it.
        $this->putJson('/api/v1/account/closings', ['user_id' => $owner->id, 'date' => '2026-12-13', 'total' => 5250, 'vat' => 250])
            ->assertOk()->assertJsonCount(1, 'days')->assertJsonPath('days.0.total', 5250);

        $this->putJson('/api/v1/account/closings', ['user_id' => $owner->id, 'date' => '2026-12-15', 'total' => 100])
            ->assertStatus(422)->assertJsonPath('message', 'لا يمكن إقفال يوم لم يأتِ بعد.');
        $this->putJson('/api/v1/account/closings', ['user_id' => $owner->id, 'date' => '2026-12-12', 'total' => 100, 'cash' => 80, 'card' => 80])
            ->assertStatus(422);

        $this->deleteJson('/api/v1/account/closings/2026-12-13?user_id='.$owner->id)->assertOk()->assertJsonCount(0, 'days');
    }

    public function test_one_account_never_sees_another_accounts_days(): void
    {
        [$a, $b] = User::factory()->count(2)->create();
        app(DailyClosings::class)->record($a, CarbonImmutable::parse('2026-12-13'), ['total' => 420000]);
        $this->getJson('/api/v1/account/closings?user_id='.$b->id)->assertOk()->assertJsonCount(0, 'days');
        $this->deleteJson('/api/v1/account/closings/2026-12-13?user_id='.$b->id)->assertOk();
        $this->assertSame(1, DailyClosing::query()->count());
    }

    public function test_najem_saves_a_day_from_chat_only_with_stated_figures(): void
    {
        $owner = User::factory()->create();
        $tools = NajemTools::for($owner->id)->asOf('2026-12-14')->heard('سجّل مبيعات اليوم 4,200 شامل الضريبة و130 طلب');
        $this->assertContains('record_daily_closing', array_column($tools->definitions(), 'name'));

        $saved = $tools->call('record_daily_closing', ['total_with_vat' => 4200, 'orders' => 130]);
        $this->assertTrue($saved['saved'] ?? false, json_encode($saved, JSON_UNESCAPED_UNICODE));
        $this->assertSame('2026-12-14', $saved['date']);
        $this->assertSame('200.00', $saved['vat_aed']);

        // A cash figure the person never wrote is refused, and nothing changes.
        $refused = $tools->call('record_daily_closing', ['total_with_vat' => 4200, 'cash' => 999]);
        $this->assertStringContainsString('did not give the cash', $refused['error']);
        $this->assertNull(DailyClosing::query()->sole()->cash_fils);
    }

    public function test_sales_summary_and_vat_draft_read_the_closings_without_foodics(): void
    {
        $owner = User::factory()->create();
        $closings = app(DailyClosings::class);
        foreach (['2026-12-07', '2026-12-08', '2026-12-09'] as $day) {
            $closings->record($owner, CarbonImmutable::parse($day), ['total' => 105000, 'orders' => 40]);
        }
        $tools = NajemTools::for($owner->id)->asOf('2026-12-14');
        $this->assertContains('my_sales_summary', array_column($tools->definitions(), 'name'));

        $sales = $tools->call('my_sales_summary', ['from' => '2026-12-07', 'to' => '2026-12-13']);
        $this->assertSame('3000.00', $sales['sales_before_vat_aed']);
        $this->assertSame('150.00', $sales['output_vat_aed']);
        $this->assertSame(120, $sales['orders']);
        $this->assertSame(['2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13'], $sales['days_without_closing']);

        $vat = $tools->call('vat_return_summary', ['from' => '2026-12-07', 'to' => '2026-12-13']);
        $this->assertSame('daily closings entered in Najem', $vat['sales_source']);
        $this->assertSame('150.00', $vat['output_vat_aed']);
        $this->assertTrue($vat['incomplete']);
        $this->assertStringContainsString('2026-12-10', $vat['note']);
    }

    public function test_with_foodics_linked_the_chat_does_not_offer_entering_closings(): void
    {
        $owner = User::factory()->create();
        FoodicsConnection::query()->create(['user_id' => $owner->id, 'access_token' => 't']);
        $names = array_column(NajemTools::for($owner->id)->definitions(), 'name');
        $this->assertNotContains('record_daily_closing', $names);
        $this->assertContains('my_sales_summary', $names);
    }

    public function test_the_weekly_report_uses_the_closings_and_names_missing_days(): void
    {
        Mail::fake();
        $owner = User::factory()->create();
        $closings = app(DailyClosings::class);
        foreach (['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12'] as $day) {
            $closings->record($owner, CarbonImmutable::parse($day), ['total' => 210000, 'orders' => 50]);
        }
        $closings->record($owner, CarbonImmutable::parse('2026-12-01'), ['total' => 105000, 'orders' => 30]);

        app(WeeklyReportService::class)->send($owner, CarbonImmutable::parse('2026-12-07', 'Asia/Dubai'));

        Mail::assertSent(NajemMail::class, function (NajemMail $mail) {
            $body = $mail->resultText;
            $this->assertStringContainsString('## المبيعات من إقفال اليوم', $body);
            $this->assertStringContainsString('| الطلبات | 300 | 30 |', $body);
            $this->assertStringContainsString('| المبيعات قبل الضريبة | 12,000.00 درهم | 1,000.00 درهم | +1,100.0% |', $body);
            $this->assertStringContainsString('**أيام بلا إقفال:** 2026-12-13', $body);
            $this->assertStringContainsString('مبني على أرقام إقفال اليوم', $body);

            return true;
        });
    }

    public function test_an_order_count_the_person_never_wrote_is_refused(): void
    {
        $owner = User::factory()->create();
        $tools = NajemTools::for($owner->id)->asOf('2026-12-14')->heard('سجّل مبيعات اليوم 4,200 شامل الضريبة');
        $refused = $tools->call('record_daily_closing', ['total_with_vat' => 4200, 'orders' => 130]);
        $this->assertStringContainsString('did not give the number of orders', $refused['error']);
        $this->assertSame(0, DailyClosing::query()->count());
    }

    public function test_a_day_already_saved_is_replaced_only_after_the_person_says_yes(): void
    {
        $owner = User::factory()->create();
        app(DailyClosings::class)->record($owner, CarbonImmutable::parse('2026-12-13'), ['total' => 420000, 'orders' => 130]);
        $input = ['date' => '2026-12-13', 'total_with_vat' => 5250];

        // First time: Najem is told the day exists and must ask; nothing changes.
        $tools = NajemTools::for($owner->id)->asOf('2026-12-14')->heard('سجّل مبيعات أمس 5,250', 'سجّل مبيعات أمس 5,250');
        $asked = $tools->call('record_daily_closing', $input);
        $this->assertStringContainsString('already has a closing (total 4200.00 AED, 130 orders)', $asked['error']);
        // The model setting replace on its own, without the person's yes, is refused too.
        $this->assertArrayHasKey('error', $tools->call('record_daily_closing', $input + ['replace' => true]));
        $this->assertSame(420000, DailyClosing::query()->sole()->total_fils);

        // The person agrees: replaced.
        $tools = NajemTools::for($owner->id)->asOf('2026-12-14')->heard("سجّل مبيعات أمس 5,250\nنعم استبدله", 'نعم استبدله');
        $saved = $tools->call('record_daily_closing', $input + ['replace' => true]);
        $this->assertTrue($saved['saved'] ?? false);
        $this->assertSame(525000, DailyClosing::query()->sole()->total_fils);
    }
}
