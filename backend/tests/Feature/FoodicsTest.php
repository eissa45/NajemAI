<?php

namespace Tests\Feature;

use App\Jobs\SyncFoodicsSales;
use App\Models\FoodicsConnection;
use App\Models\FoodicsDailySale;
use App\Models\User;
use App\Services\FoodicsPos;
use App\Services\Tools\NajemTools;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request as HttpRequest;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Queue;
use Tests\TestCase;

class FoodicsTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        config()->set('services.foodics', [
            'client_id' => 'fid', 'client_secret' => 'fsecret', 'redirect_uri' => 'https://najemai.ae/api/integrations/foodics/callback',
            'sandbox' => false, 'pause_ms' => 0,
        ]);
    }

    /** One order as Foodics lists it: total with VAT, and the VAT on the order's taxes. */
    private function order(int $reference, float $total, float $vat, string $date = '2026-12-01', int $status = 4): array
    {
        return ['order' => [
            'id' => 'o-'.$reference,
            'reference' => sprintf('%05d', $reference),
            'status' => $status,
            'business_date' => $date,
            'total_price' => $total,
            'taxes' => $vat > 0 ? [['id' => 'vat', 'name' => 'VAT', 'rate' => 5, 'pivot' => ['amount' => $vat, 'rate' => 5]]] : [],
        ]];
    }

    private function connection(User $user): FoodicsConnection
    {
        return FoodicsConnection::query()->create(['user_id' => $user->id, 'access_token' => 'tok-1', 'business_name' => 'Laloca']);
    }

    public function test_connecting_checks_the_state_keeps_the_token_secret_and_reads_past_sales(): void
    {
        Queue::fake();
        Http::fake([
            'api.foodics.com/oauth/token' => Http::response(['token_type' => 'Bearer', 'access_token' => 'tok-secret']),
            'api.foodics.com/v5/whoami' => Http::response(['data' => ['business' => ['name' => 'Laloca Coffee']]]),
        ]);
        $user = User::factory()->create();

        $url = $this->postJson('/api/v1/account/connect/foodics/start', ['user_id' => $user->id])->assertOk()->json('url');
        $this->assertStringStartsWith('https://console.foodics.com/authorize?', $url);
        parse_str((string) parse_url($url, PHP_URL_QUERY), $query);
        $this->assertSame('fid', $query['client_id']);

        // A state issued to another account is refused.
        $other = User::factory()->create();
        $this->postJson('/api/v1/account/connect/foodics/callback', ['user_id' => $other->id, 'code' => 'c', 'state' => $query['state']])->assertStatus(422);

        $body = $this->postJson('/api/v1/account/connect/foodics/callback', ['user_id' => $user->id, 'code' => 'grant', 'state' => $query['state']])
            ->assertOk()->assertJsonPath('connected', true)->assertJsonPath('business_name', 'Laloca Coffee')->getContent();
        $this->assertStringNotContainsString('tok-secret', $body);

        // The token is stored encrypted, and the code was traded with the app's own redirect.
        $this->assertStringNotContainsString('tok-secret', (string) FoodicsConnection::query()->toBase()->value('access_token'));
        Http::assertSent(fn (HttpRequest $r) => $r->url() === 'https://api.foodics.com/oauth/token'
            && $r['code'] === 'grant' && $r['redirect_uri'] === 'https://najemai.ae/api/integrations/foodics/callback');
        Http::assertSent(fn (HttpRequest $r) => str_starts_with($r->url(), 'https://api.foodics.com/v5/whoami') && $r->hasHeader('Authorization', 'Bearer tok-secret'));

        // The state is single use.
        $this->postJson('/api/v1/account/connect/foodics/callback', ['user_id' => $user->id, 'code' => 'grant', 'state' => $query['state']])->assertStatus(422);

        Queue::assertPushed(SyncFoodicsSales::class, fn (SyncFoodicsSales $job) => $job->to === CarbonImmutable::today()->subDay()->toDateString()
            && $job->from === CarbonImmutable::today()->subDays(FoodicsPos::BACKFILL_DAYS)->toDateString());

        $this->deleteJson('/api/v1/account/connect/foodics?user_id='.$user->id)->assertOk()->assertJsonPath('connected', false);
        $this->assertSame(0, FoodicsConnection::query()->count());
    }

    public function test_start_is_refused_until_the_server_has_the_app(): void
    {
        config()->set('services.foodics.client_secret', null);
        $user = User::factory()->create();
        $this->postJson('/api/v1/account/connect/foodics/start', ['user_id' => $user->id])->assertStatus(422);
        $this->getJson('/api/v1/account/connect/foodics?user_id='.$user->id)->assertOk()->assertJsonPath('configured', false);
    }

    public function test_a_day_is_read_page_by_page_and_only_closed_orders_of_that_day_count(): void
    {
        $first = [];
        for ($i = 1; $i <= 50; $i++) {
            $first[] = $this->order($i, 21.00, 1.00); // 20.00 + 1.00 VAT
        }
        $second = [
            $this->order(51, 10.50, 0.50),
            $this->order(52, 99.00, 4.71, status: 5),        // returned: not a sale
            $this->order(53, 50.00, 2.38, '2026-11-30'),     // another business day
            $this->order(54, 0.0, 0.0),                       // a zero bill still counts as an order
            $this->order(51, 10.50, 0.50),                    // repeated in a reply: counted once
        ];
        Http::fake(['api.foodics.com/v5/orders*' => function (HttpRequest $r) use ($first, $second) {
            $this->assertTrue($r->hasHeader('Authorization', 'Bearer tok-1'));
            $this->assertSame('2026-12-01', $r['filter[business_date]']);
            $this->assertSame('4', (string) $r['filter[status]']);
            $this->assertSame('reference', $r['sort']);

            return Http::response(['data' => match ($r['filter[reference_after]']) {
                '0' => $first,
                '00050' => $second,
                default => [],
            }]);
        }]);
        $connection = $this->connection(User::factory()->create());

        $day = app(FoodicsPos::class)->syncDay($connection, CarbonImmutable::parse('2026-12-01'));

        $this->assertSame(52, $day->orders);
        $this->assertSame(50 * 2100 + 1050, $day->total_fils);
        $this->assertSame(50 * 100 + 50, $day->vat_fils);
        $this->assertSame(50 * 2000 + 1000, $day->net_fils);
        Http::assertSentCount(2);
    }

    public function test_the_sales_tool_reads_kept_days_reads_recent_ones_live_and_queues_the_rest(): void
    {
        Queue::fake();
        Http::fake(['api.foodics.com/v5/orders*' => fn (HttpRequest $r) => Http::response(['data' => $r['filter[reference_after]'] === '0'
            ? [$this->order(1, 105.00, 5.00, $r['filter[business_date]'])]
            : []])]);
        $owner = User::factory()->create();
        $connection = $this->connection($owner);
        // Days read after they closed are final; one was read before it ended.
        foreach (['2026-12-01', '2026-12-02', '2026-12-03'] as $date) {
            FoodicsDailySale::query()->create(['foodics_connection_id' => $connection->id, 'business_date' => $date, 'orders' => 10,
                'net_fils' => 100000, 'vat_fils' => 5000, 'total_fils' => 105000, 'synced_at' => CarbonImmutable::parse($date)->addDays(2)]);
        }
        FoodicsDailySale::query()->create(['foodics_connection_id' => $connection->id, 'business_date' => '2026-12-04', 'orders' => 1,
            'net_fils' => 1, 'vat_fils' => 1, 'total_fils' => 2, 'synced_at' => CarbonImmutable::parse('2026-12-04 12:00')]);

        $tools = NajemTools::for($owner->id)->asOf('2026-12-10');
        $this->assertContains('my_sales_summary', array_column($tools->definitions(), 'name'));
        $out = $tools->call('my_sales_summary', ['from' => '2026-12-01', 'to' => '2026-12-10']);

        // 3 kept days + the 3 latest days read live (10th, 9th, 8th); 4th to 7th go to the queue,
        // and of those only the 4th has a row so far (counted as it stands), so three are missing.
        $this->assertSame(30 + 1 + 3, $out['closed_orders']);
        $this->assertSame('3300.01', $out['sales_before_vat_aed']);
        $this->assertSame('165.01', $out['output_vat_aed']);
        $this->assertSame('3465.02', $out['total_aed']);
        $this->assertSame(3, $out['missing_days']);
        $this->assertStringContainsString('incomplete', $out['note']);
        Queue::assertPushed(SyncFoodicsSales::class, fn (SyncFoodicsSales $job) => $job->from === '2026-12-04' && $job->to === '2026-12-07');
    }

    public function test_the_sales_tool_is_offered_only_to_an_account_with_a_link_and_asks_for_a_missing_period(): void
    {
        $owner = User::factory()->create();
        $stranger = User::factory()->create();
        $this->connection($owner);

        $this->assertNotContains('my_sales_summary', array_column(NajemTools::for($stranger->id)->definitions(), 'name'));
        $this->assertSame(['error' => 'unknown tool'], NajemTools::for($stranger->id)->call('my_sales_summary', ['from' => '2026-12-01', 'to' => '2026-12-02']));
        $this->assertNotContains('my_sales_summary', array_column(NajemTools::for(null)->definitions(), 'name'));

        $this->assertStringContainsString('ask the person', NajemTools::for($owner->id)->call('my_sales_summary', ['to' => '2026-12-02'])['error']);
    }

    private function invoice(User $user, string $status, float $subtotal, ?string $date): void
    {
        \App\Models\PurchaseInvoice::query()->forceCreate([
            'user_id' => $user->id, 'reference' => 'NJM-'.uniqid(), 'invoice_number' => uniqid(), 'supplier_name' => 'مورد البن',
            'supplier_trn' => '100123456789012', 'invoice_date' => $date, 'currency' => 'AED',
            'subtotal' => $subtotal, 'vat_total' => round($subtotal * 0.05, 2), 'grand_total' => round($subtotal * 1.05, 2),
            'status' => $status, 'threshold_aed' => 10000, 'decision' => 'auto', 'ledger_entries' => [],
        ]);
    }

    public function test_the_vat_return_nets_foodics_output_vat_against_posted_input_vat(): void
    {
        Queue::fake();
        $owner = User::factory()->create();
        $connection = $this->connection($owner);
        // A quarter of kept, final sales: 90 days of 1,000.00 before VAT and 50.00 VAT.
        for ($day = CarbonImmutable::parse('2026-07-01'); $day->lte(CarbonImmutable::parse('2026-09-30')); $day = $day->addDay()) {
            FoodicsDailySale::query()->create(['foodics_connection_id' => $connection->id, 'business_date' => $day->toDateString(), 'orders' => 40,
                'net_fils' => 100000, 'vat_fils' => 5000, 'total_fils' => 105000, 'synced_at' => $day->addDays(2)]);
        }
        $this->invoice($owner, 'posted', 20000, '2026-08-10');           // input VAT 1,000.00
        $this->invoice($owner, 'posted', 6000, '2026-09-30');            // 300.00, last day counts
        $this->invoice($owner, 'posted', 50000, '2026-10-01');           // next quarter
        $this->invoice($owner, 'pending_approval', 4000, '2026-09-01');  // not yet approved
        $this->invoice($owner, 'rejected', 8000, '2026-09-02');
        $this->invoice(User::factory()->create(), 'posted', 99999, '2026-08-01'); // another business

        $tools = NajemTools::for($owner->id)->asOf('2026-12-12');
        $this->assertContains('vat_return_summary', array_column($tools->definitions(), 'name'));
        $out = $tools->call('vat_return_summary', ['from' => '2026-07-01', 'to' => '2026-09-30', 'sales_before_vat' => 1]);

        $this->assertArrayNotHasKey('error', $out, json_encode($out));
        $this->assertSame('foodics', $out['sales_source']);           // a figure the model passes is not used over Foodics
        $this->assertSame('92000.00', $out['sales_before_vat_aed']);  // 92 days
        $this->assertSame('4600.00', $out['output_vat_aed']);
        $this->assertSame(2, $out['posted_purchase_invoices']);
        $this->assertSame('26000.00', $out['purchases_before_vat_aed']);
        $this->assertSame('1300.00', $out['input_vat_aed']);
        $this->assertSame('3300.00', $out['net_vat_payable_aed']);
        $this->assertSame('2026-10-28', $out['filing_deadline']);
        $this->assertFalse($out['incomplete']);
        $this->assertStringContainsString('1 purchase invoice(s)', $out['note']);
    }

    public function test_the_vat_return_without_foodics_uses_stated_sales_or_asks_for_them(): void
    {
        $owner = User::factory()->create();
        $this->invoice($owner, 'posted', 30000, null); // no invoice date: the day it was recorded counts
        $tools = NajemTools::for($owner->id)->asOf('2026-12-12');
        $today = CarbonImmutable::now('Asia/Dubai');
        $period = ['from' => $today->startOfMonth()->toDateString(), 'to' => $today->endOfMonth()->toDateString()];

        $asked = $tools->call('vat_return_summary', $period);
        $this->assertStringContainsString('link Foodics', $asked['error']);
        $this->assertStringContainsString('ask the person', $tools->call('vat_return_summary', $period + ['sales_before_vat' => 0])['error']);
        $this->assertStringContainsString('ask the person', $tools->call('vat_return_summary', ['to' => '2026-09-30'])['error']);

        // Purchases above sales: a refund, and the 5% assumption is spelt out.
        $out = $tools->call('vat_return_summary', $period + ['sales_before_vat' => 20000]);
        $this->assertSame('stated by the person', $out['sales_source']);
        $this->assertSame('1000.00', $out['output_vat_aed']);
        $this->assertSame('1500.00', $out['input_vat_aed']);
        $this->assertSame('500.00', $out['net_vat_refundable_aed']);
        $this->assertArrayNotHasKey('net_vat_payable_aed', $out);
        $this->assertStringContainsString('5%', $out['note']);

        $this->assertSame('0.00', $tools->call('vat_return_summary', $period + ['sales_before_vat' => 30000, 'output_vat' => 1500])['net_vat_payable_aed']);
        $this->assertNotContains('vat_return_summary', array_column(NajemTools::for(null)->definitions(), 'name'));
    }

    public function test_the_vat_return_sets_aside_figures_the_person_never_wrote(): void
    {
        $owner = User::factory()->create();
        $period = ['from' => '2026-11-01', 'to' => '2026-11-30'];
        $asked = fn (string $question) => NajemTools::for($owner->id)->asOf('2026-12-12')->heard($question);

        // As on najemai.ae: the person gave the sales, the model worked out 6,000 itself and sent it as output_vat.
        $out = $asked('مبيعاتي في نوفمبر 2026 كانت 120,000 درهم قبل الضريبة، كم ضريبة القيمة المضافة المستحقة عليّ؟')
            ->call('vat_return_summary', $period + ['sales_before_vat' => 120000, 'output_vat' => 6000]);
        $this->assertSame('6000.00', $out['output_vat_aed']);
        $this->assertStringContainsString('5%', $out['note']);

        // An output VAT the person did write is used as given (some sales zero-rated).
        $given = $asked('مبيعات نوفمبر ١٢٠٬٠٠٠ درهم، وضريبة المخرجات في نظامي 5,400.50 درهم')
            ->call('vat_return_summary', $period + ['sales_before_vat' => 120000, 'output_vat' => 5400.5]);
        $this->assertSame('5400.50', $given['output_vat_aed']);
        $this->assertStringNotContainsString('5%', $given['note']);

        // Amounts in words count as written.
        $this->assertSame('6000.00', $asked('مبيعاتي 120 ألف درهم في نوفمبر')->call('vat_return_summary', $period + ['sales_before_vat' => 120000])['output_vat_aed']);
        $this->assertSame('60000.00', $asked('بعنا بـ 1.2 مليون')->call('vat_return_summary', $period + ['sales_before_vat' => 1200000])['output_vat_aed']);

        // Sales nobody gave are refused, and the model is told to ask.
        $this->assertStringContainsString('ask the person', $asked('كم ضريبة القيمة المضافة المستحقة عليّ لنوفمبر؟')
            ->call('vat_return_summary', $period + ['sales_before_vat' => 50000])['error']);
        // 120000 is not read inside a longer number.
        $this->assertArrayHasKey('error', $asked('رقم الرخصة 1120000')->call('vat_return_summary', $period + ['sales_before_vat' => 120000]));
    }

    public function test_a_revoked_token_is_reported_in_arabic(): void
    {
        Http::fake(['api.foodics.com/v5/orders*' => Http::response(['message' => 'Unauthenticated.'], 401)]);
        $connection = $this->connection(User::factory()->create());

        try {
            app(FoodicsPos::class)->sync($connection, CarbonImmutable::parse('2026-12-01'), CarbonImmutable::parse('2026-12-01'), pace: false);
            $this->fail('expected the sync to stop');
        } catch (\RuntimeException $e) {
            $this->assertStringContainsString('افصل الربط ثم اربطه من جديد', $e->getMessage());
        }
        $this->assertStringContainsString('Foodics', (string) $connection->refresh()->sync_error);
        $this->assertStringNotContainsString('Unauthenticated', (string) $connection->sync_error);
    }

    public function test_a_long_backfill_is_read_in_short_jobs_and_stops_on_a_refusal(): void
    {
        Queue::fake();
        $refuse = false;
        Http::fake(['api.foodics.com/v5/orders*' => function () use (&$refuse) {
            return $refuse ? Http::response([], 429) : Http::response(['data' => []]);
        }]);
        $connection = $this->connection(User::factory()->create());

        (new SyncFoodicsSales($connection->id, '2026-12-01', '2026-12-10'))->handle(app(FoodicsPos::class));

        $this->assertSame(FoodicsPos::DAYS_PER_JOB, FoodicsDailySale::query()->count());
        $this->assertSame('2026-12-07', $connection->refresh()->synced_through->toDateString());
        Queue::assertPushed(SyncFoodicsSales::class, fn (SyncFoodicsSales $job) => $job->from === '2026-12-08' && $job->to === '2026-12-10');

        // A refused token stops the run: nothing more is queued, and the page shows why.
        Queue::fake();
        $refuse = true;
        (new SyncFoodicsSales($connection->id, '2026-12-08', '2026-12-10'))->handle(app(FoodicsPos::class));
        Queue::assertNothingPushed();
        $this->assertStringContainsString('حد الطلبات', (string) $connection->refresh()->sync_error);
    }
}
