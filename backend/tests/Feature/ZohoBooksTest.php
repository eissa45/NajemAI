<?php

namespace Tests\Feature;

use App\Models\PurchaseInvoice;
use App\Models\User;
use App\Models\ZohoBooksConnection;
use App\Services\ZohoBooks;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request as HttpRequest;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class ZohoBooksTest extends TestCase
{
    use RefreshDatabase;

    private const ACCOUNTS = [
        ['account_id' => 'A-EXP', 'account_name' => 'Purchases', 'account_code' => '5100', 'account_type' => 'expense'],
        ['account_id' => 'A-VAT', 'account_name' => 'Input VAT', 'account_code' => '1410', 'account_type' => 'other_current_asset'],
        ['account_id' => 'A-AP', 'account_name' => 'Accounts Payable', 'account_code' => '2100', 'account_type' => 'accounts_payable'],
    ];

    protected function setUp(): void
    {
        parent::setUp();
        config()->set('najem_orchestrator.whatsapp', ['token' => null, 'phone_number_id' => null, 'approver' => null, 'graph_version' => 'v21.0']);
        config()->set('services.zoho_books', ['client_id' => 'cid', 'client_secret' => 'csecret', 'redirect_uri' => 'https://najemai.ae/api/integrations/zoho/callback']);
    }

    /** Zoho's token, organisation, chart and journal endpoints, in the Middle East data centre. */
    private function fakeZoho(int $journalStatus = 201): void
    {
        Http::fake([
            'accounts.zoho.ae/oauth/v2/token/revoke*' => Http::response(['status' => 'success']),
            'accounts.zoho.ae/oauth/v2/token' => Http::response(['access_token' => 'at-1', 'refresh_token' => 'rt-1', 'api_domain' => 'https://www.zohoapis.ae', 'expires_in' => 3600]),
            'www.zohoapis.ae/books/v3/organizations*' => Http::response(['code' => 0, 'organizations' => [['organization_id' => '900', 'name' => 'Desert Trading LLC', 'currency_code' => 'AED']]]),
            'www.zohoapis.ae/books/v3/chartofaccounts*' => Http::response(['code' => 0, 'chartofaccounts' => self::ACCOUNTS]),
            'www.zohoapis.ae/books/v3/journals/*' => Http::response(['code' => 0, 'message' => 'deleted']),
            // A refusal first when asked, then success: the retry goes through.
            'www.zohoapis.ae/books/v3/journals*' => $journalStatus === 201
                ? Http::response(['code' => 0, 'journal' => ['journal_id' => 'J-77']], 201)
                : Http::sequence()
                    ->push(['code' => 1001, 'message' => 'raw provider detail'], $journalStatus)
                    ->push(['code' => 0, 'journal' => ['journal_id' => 'J-78']], 201),
        ]);
    }

    private function connect(User $user): void
    {
        $url = $this->postJson('/api/v1/account/connect/zoho/start', ['user_id' => $user->id])->assertOk()->json('url');
        parse_str((string) parse_url($url, PHP_URL_QUERY), $query);
        $this->assertSame(ZohoBooks::SCOPES, $query['scope']);
        $this->assertSame('offline', $query['access_type']);

        $this->postJson('/api/v1/account/connect/zoho/callback', [
            'user_id' => $user->id, 'code' => 'grant-code', 'state' => $query['state'], 'accounts_server' => 'https://accounts.zoho.ae',
        ])->assertOk()
            ->assertJsonPath('connected', true)
            ->assertJsonPath('ready', true)
            ->assertJsonPath('organization.name', 'Desert Trading LLC')
            ->assertJsonPath('accounts.expense_account_id', 'A-EXP')
            ->assertJsonPath('accounts.vat_account_id', 'A-VAT')
            ->assertJsonPath('accounts.payable_account_id', 'A-AP');
    }

    private function invoice(User $user, string $number, float $unitPrice): array
    {
        return [
            'user_id' => $user->id,
            'invoice' => ['supplier_name' => 'Gulf Supplies', 'supplier_trn' => '100123456700003', 'invoice_number' => $number, 'invoice_date' => '2026-12-01'],
            'lines' => [['description' => 'Materials', 'quantity' => 1, 'unit_price' => $unitPrice, 'taxable' => true]],
        ];
    }

    public function test_connecting_picks_the_only_organisation_and_suggests_the_accounts_and_keeps_tokens_secret(): void
    {
        $this->fakeZoho();
        $user = User::factory()->create();
        $this->connect($user);

        $connection = ZohoBooksConnection::query()->sole();
        $this->assertSame('rt-1', $connection->refresh_token);
        $this->assertNotSame('rt-1', $connection->getRawOriginal('refresh_token'), 'stored encrypted');
        $this->getJson('/api/v1/account/connect/zoho?user_id='.$user->id)->assertOk()->assertDontSee('rt-1')->assertDontSee('at-1');
        Http::assertSent(fn (HttpRequest $r) => $r->url() === 'https://accounts.zoho.ae/oauth/v2/token' && $r['code'] === 'grant-code' && $r['client_secret'] === 'csecret');
    }

    public function test_the_state_is_bound_to_the_account_and_used_once(): void
    {
        $this->fakeZoho();
        [$user, $other] = User::factory()->count(2)->create();
        $url = $this->postJson('/api/v1/account/connect/zoho/start', ['user_id' => $user->id])->json('url');
        parse_str((string) parse_url($url, PHP_URL_QUERY), $query);

        $this->postJson('/api/v1/account/connect/zoho/callback', ['user_id' => $other->id, 'code' => 'c', 'state' => $query['state']])->assertStatus(422);
        $this->postJson('/api/v1/account/connect/zoho/callback', ['user_id' => $user->id, 'code' => 'c', 'state' => $query['state'], 'accounts_server' => 'https://evil.example.com'])->assertStatus(422);
        $this->postJson('/api/v1/account/connect/zoho/callback', ['user_id' => $user->id, 'code' => 'c', 'state' => 'forged'])->assertStatus(422);
        $this->assertSame(0, ZohoBooksConnection::query()->count());
        Http::assertNotSent(fn (HttpRequest $r) => str_contains($r->url(), 'evil.example.com'));
    }

    public function test_a_posted_invoice_becomes_a_balanced_journal_once(): void
    {
        $this->fakeZoho();
        $user = User::factory()->create();
        $this->connect($user);

        $this->postJson('/api/v1/invoices/post-ledger', $this->invoice($user, 'INV-1', 1000))
            ->assertCreated()
            ->assertJsonPath('zoho_status', ZohoBooks::PUSHED);

        Http::assertSent(function (HttpRequest $r) {
            if (! str_starts_with($r->url(), 'https://www.zohoapis.ae/books/v3/journals?organization_id=900')) {
                return false;
            }
            $lines = collect($r['line_items']);

            return $r->header('Authorization') === ['Zoho-oauthtoken at-1']
                && $r['journal_date'] === '2026-12-01'
                && str_starts_with($r['reference_number'], 'NJM-')
                && $lines->firstWhere('account_id', 'A-EXP')['amount'] == 1000 && $lines->firstWhere('account_id', 'A-EXP')['debit_or_credit'] === 'debit'
                && $lines->firstWhere('account_id', 'A-VAT')['amount'] == 50
                && $lines->firstWhere('account_id', 'A-AP')['amount'] == 1050 && $lines->firstWhere('account_id', 'A-AP')['debit_or_credit'] === 'credit';
        });
        $this->assertSame('J-77', PurchaseInvoice::query()->sole()->zoho_journal_id);

        // A retry of a pushed invoice sends nothing more.
        $reference = PurchaseInvoice::query()->sole()->reference;
        $this->postJson("/api/v1/invoices/$reference/zoho", ['user_id' => $user->id])->assertOk();
        Http::assertSentCount(1 + 1 + 1 + 1 + 1); // token, organisations twice, chart, one journal
    }

    public function test_an_invoice_awaiting_approval_reaches_zoho_only_once_approved(): void
    {
        $this->fakeZoho();
        $user = User::factory()->create();
        $this->connect($user);

        $reference = $this->postJson('/api/v1/invoices/post-ledger', $this->invoice($user, 'INV-2', 60000))
            ->assertCreated()->assertJsonPath('zoho_status', null)->json('reference');
        Http::assertNotSent(fn (HttpRequest $r) => str_contains($r->url(), '/journals'));

        $this->postJson("/api/v1/admin/invoices/$reference/approve")->assertOk();
        $this->assertSame(ZohoBooks::PUSHED, PurchaseInvoice::query()->sole()->zoho_status);
    }

    public function test_a_refused_journal_is_kept_on_the_invoice_in_arabic_and_can_be_retried(): void
    {
        $this->fakeZoho(400);
        $user = User::factory()->create();
        $this->connect($user);

        $created = $this->postJson('/api/v1/invoices/post-ledger', $this->invoice($user, 'INV-3', 1000))
            ->assertCreated()
            ->assertJsonPath('status', PurchaseInvoice::STATUS_POSTED)
            ->assertJsonPath('zoho_status', ZohoBooks::FAILED);
        $this->assertStringNotContainsString('raw provider detail', (string) $created->json('zoho_error'));
        $this->assertStringContainsString('Zoho Books', (string) $created->json('zoho_error'));

        $this->postJson('/api/v1/invoices/'.$created->json('reference').'/zoho', ['user_id' => $user->id])
            ->assertOk()->assertJsonPath('zoho_status', ZohoBooks::PUSHED)->assertJsonPath('zoho_error', null);
    }

    public function test_withdrawing_removes_the_journal_and_resending_posts_the_corrected_one(): void
    {
        $this->fakeZoho();
        $user = User::factory()->create();
        $this->connect($user);
        $reference = $this->postJson('/api/v1/invoices/post-ledger', $this->invoice($user, 'INV-4', 1000))->json('reference');

        $this->postJson("/api/v1/invoices/$reference/withdraw", ['user_id' => $user->id])->assertOk()->assertJsonPath('zoho_status', ZohoBooks::REMOVED);
        Http::assertSent(fn (HttpRequest $r) => $r->method() === 'DELETE' && str_starts_with($r->url(), 'https://www.zohoapis.ae/books/v3/journals/J-77?organization_id=900'));

        $this->putJson("/api/v1/invoices/$reference", $this->invoice($user, 'INV-4', 2000))->assertOk()->assertJsonPath('zoho_status', ZohoBooks::PUSHED);
    }

    public function test_without_a_connection_nothing_is_sent_and_disconnecting_revokes_the_grant(): void
    {
        $this->fakeZoho();
        $user = User::factory()->create();
        $this->postJson('/api/v1/invoices/post-ledger', $this->invoice($user, 'INV-5', 1000))->assertCreated()->assertJsonPath('zoho_status', null);
        Http::assertNothingSent();

        $this->connect($user);
        $this->deleteJson('/api/v1/account/connect/zoho', ['user_id' => $user->id])->assertOk()->assertJsonPath('connected', false);
        $this->assertSame(0, ZohoBooksConnection::query()->count());
        Http::assertSent(fn (HttpRequest $r) => $r->url() === 'https://accounts.zoho.ae/oauth/v2/token/revoke' && $r['token'] === 'rt-1');
    }

    public function test_accounts_outside_the_chart_are_refused_and_an_unconfigured_server_says_so(): void
    {
        $this->fakeZoho();
        $user = User::factory()->create();
        $this->connect($user);
        $this->putJson('/api/v1/account/connect/zoho', ['user_id' => $user->id, 'organization_id' => '900', 'expense_account_id' => 'NOT-MINE'])->assertStatus(422);
        $this->putJson('/api/v1/account/connect/zoho', ['user_id' => $user->id, 'organization_id' => '900', 'auto_push' => false])->assertOk()->assertJsonPath('auto_push', false);

        config()->set('services.zoho_books.client_id', null);
        $this->postJson('/api/v1/account/connect/zoho/start', ['user_id' => $user->id])->assertStatus(422);
        $this->getJson('/api/v1/account/connect/zoho?user_id='.$user->id)->assertJsonPath('configured', false);
    }
}
