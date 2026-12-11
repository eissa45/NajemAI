<?php

namespace Tests\Feature;

use App\Models\AutomationWorkflow;
use App\Models\PurchaseInvoice;
use App\Services\AgentCatalogService;
use App\Services\PrivacyGuardService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request as HttpRequest;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class NajemOrchestratorApiTest extends TestCase
{
    use RefreshDatabase;

    private const LEGAL_PROMPT = 'أريد تدقيق عقد توريد تجاري وتجهيز صحيفة دعوى للمحكمة';

    public function test_catalog_holds_196_agents_across_five_companies(): void
    {
        $catalog = app(AgentCatalogService::class);

        $this->assertCount(196, $catalog->agents());
        $this->assertSame(
            ['finance' => 52, 'legal' => 54, 'operations' => 49, 'marketing' => 20, 'real_estate' => 21],
            collect($catalog->companies())->pluck('agent_count', 'id')->all(),
        );
        $this->assertSame(
            ['Finance & Accounting', 'Judicial, Legal & Compliance', 'Operations & Execution', 'Marketing & Advertising', 'Real Estate & Property Management'],
            collect($catalog->companies())->pluck('domain')->all(),
        );
        $this->assertCount(196, collect($catalog->agents())->pluck('id')->unique());

        $this->getJson('/api/v1/orchestrator/catalog')->assertOk()->assertJsonPath('agent_count', 196);
    }

    public function test_tokenisation_prompts_reach_the_digital_asset_agents(): void
    {
        $catalog = app(AgentCatalogService::class);
        $ids = fn (string $prompt): array => array_column($catalog->select($prompt), 'id');

        $this->assertContains('RE-021', $ids('أريد ترميز العقار في دبي وبيعه بالملكية الجزئية'));
        $this->assertContains('LGL-051', $ids('ما الجهة التي تنظم ترميز الأصول والأصول الافتراضية؟'));
        $this->assertContains('LGL-052', $ids('هيكلة إصدار أوراق مالية رقمية مع FSRA'));
        $this->assertContains('LGL-053', $ids('متطلبات VARA وقاعدة السفر لمنصة عملات مشفرة'));
        $this->assertContains('FIN-051', $ids('كيف أسجل قيود العملات المشفرة؟'));

        // Each new agent brings the boundary of regulated advice with it, except the accountant.
        $skills = array_column($catalog->skillsFor([$catalog->find('LGL-051')]), 'id');
        $this->assertContains('regulated-advice-boundary', $skills);
        $this->assertContains('uae-va-jurisdiction', $skills);

        // Litigation in the ADGM courts is still routed to the litigation agent alone.
        $this->assertNotContains('LGL-052', $ids('رفع دعوى أمام محاكم سوق أبوظبي'));
    }

    public function test_by_default_a_legal_prompt_is_marked_for_the_organisation_memory(): void
    {
        $this->postJson('/api/v1/orchestrator/synthesize', ['prompt' => self::LEGAL_PROMPT])
            ->assertCreated()
            ->assertJsonPath('legal_context', true)
            ->assertJsonPath('engine.mode', 'ollama_local')
            ->assertJsonPath('engine.model', 'org-memory')
            ->assertJsonPath('engine.badge_ar', 'قانوني · ذاكرة المنشأة');
    }

    public function test_legal_prompt_picks_legal_agents_grounded_in_memory(): void
    {
        $response = $this->postJson('/api/v1/orchestrator/synthesize', ['prompt' => self::LEGAL_PROMPT])
            ->assertCreated()
            ->assertJsonPath('legal_context', true)
            ->assertJsonPath('engine.mode', 'ollama_local')
            ->assertJsonPath('engine.model', 'org-memory')
            ->assertJsonPath('stages.5.config.channels', ['email', 'whatsapp', 'webhook', 'dashboard']);

        $this->assertSame(
            ['trigger', 'privacy_guard', 'agent_core', 'decision_gate', 'system_sync', 'notification'],
            array_column($response->json('stages'), 'key'),
        );

        $agents = $response->json('agents');
        $this->assertGreaterThanOrEqual(1, count($agents));
        $this->assertLessThanOrEqual(4, count($agents));
        $this->assertSame('legal', $agents[0]['company']);
        $this->assertContains('LGL-003', array_column($agents, 'id'), 'The statement-of-claim drafter should be chosen.');

        $this->assertSame(1, AutomationWorkflow::where('engine', 'ollama_local')->count());
    }

    public function test_finance_prompt_stays_on_cloud_unless_forced(): void
    {
        $prompt = 'تدقيق فاتورة مورد وحساب ضريبة القيمة المضافة';

        $this->postJson('/api/v1/orchestrator/synthesize', ['prompt' => $prompt])
            ->assertCreated()
            ->assertJsonPath('engine.mode', 'cloud')
            ->assertJsonPath('agents.0.company', 'finance')
            ->assertJsonPath('stages.3.config.threshold_aed', 50000);

        $this->postJson('/api/v1/orchestrator/synthesize', ['prompt' => $prompt, 'force_local_ollama' => true, 'threshold_aed' => 20000])
            ->assertCreated()
            ->assertJsonPath('engine.mode', 'ollama_local')
            ->assertJsonPath('engine.reason', 'forced')
            ->assertJsonPath('threshold_aed', 20000);
    }

    public function test_prompts_are_stored_masked(): void
    {
        $this->postJson('/api/v1/orchestrator/synthesize', [
            'prompt' => 'تحويل للمورد على AE070331234567890123456 صاحب الهوية 784-1990-1234567-8',
        ])->assertCreated();

        $stored = AutomationWorkflow::sole()->prompt_masked;
        $this->assertStringNotContainsString('AE070331234567890123456', $stored);
        $this->assertStringNotContainsString('1234567-8', $stored);
        $this->assertStringContainsString('784-****-*******-8', $stored);
    }

    public function test_privacy_guard_masks_emirates_id_and_iban_formats(): void
    {
        $guard = new PrivacyGuardService;

        $this->assertSame('ID 784-****-*******-3 end', $guard->mask('ID 784-1985-7654321-3 end'));
        $this->assertSame('784-****-*******-3', $guard->mask('784198576543213'));
        $this->assertSame('IBAN AE** *** **** **** **** ***.', $guard->mask('IBAN AE070331234567890123456.'));
        $this->assertSame('AE** *** **** **** **** ***', $guard->mask('AE07 0331 2345 6789 0123 456'));
        // A UAE mobile is masked as a mobile, never mistaken for an ID; a landline stays as it is.
        $this->assertSame('Phone +971 5* *** **67', $guard->mask('Phone 0501234567'));
        $this->assertSame('Office 0401234567', $guard->mask('Office 0401234567'));
    }

    public function test_recalculation_auto_passes_at_45000_and_escalates_at_55000(): void
    {
        $lines = [
            ['description' => 'Steel beams', 'quantity' => 10, 'unit_price' => 3000, 'taxable' => true],
            ['description' => 'Site survey', 'quantity' => 1, 'unit_price' => 12857.14, 'taxable' => true],
        ];

        $this->postJson('/api/v1/invoices/audit-recalculate', ['lines' => $lines])
            ->assertOk()
            ->assertJsonPath('subtotal', '42857.14')
            ->assertJsonPath('vat_total', '2142.86')
            ->assertJsonPath('grand_total', '45000.00')
            ->assertJsonPath('grand_total_fils', 4500000)
            ->assertJsonPath('decision', 'AUTO_PASS');

        $lines[] = ['description' => 'Crane hire', 'quantity' => 1, 'unit_price' => 9523.81, 'taxable' => true];

        $this->postJson('/api/v1/invoices/audit-recalculate', ['lines' => $lines])
            ->assertOk()
            ->assertJsonPath('grand_total', '55000.00')
            ->assertJsonPath('decision', 'ESCALATE_WHATSAPP');
    }

    public function test_amounts_are_exact_decimal_strings_whatever_the_float_precision(): void
    {
        // Hosts with serialize_precision=17 print the float 9523.81 as 9523.809999999999.
        $previous = ini_set('serialize_precision', '17');
        try {
            $body = $this->postJson('/api/v1/invoices/audit-recalculate', ['lines' => [
                ['description' => 'Crane hire', 'quantity' => 2.5, 'unit_price' => 9523.81, 'taxable' => true],
                ['description' => 'Fee', 'quantity' => 0.1, 'unit_price' => 0.3, 'taxable' => true],
            ]])->assertOk()->getContent();
        } finally {
            ini_set('serialize_precision', (string) $previous);
        }

        $this->assertStringContainsString('"quantity":"2.5","unit_price":"9523.81"', $body);
        $this->assertStringContainsString('"net":"23809.53","vat":"1190.48","total":"25000.01"', $body);
        $this->assertStringContainsString('"quantity":"0.1","unit_price":"0.30","taxable":true,"net":"0.03","vat":"0.00"', $body);
        $this->assertDoesNotMatchRegularExpression('/\d\.\d{3,}/', $body);
    }

    public function test_exempt_lines_carry_no_vat_and_the_threshold_is_inclusive(): void
    {
        $this->postJson('/api/v1/invoices/audit-recalculate', ['lines' => [
            ['description' => 'Exempt service', 'quantity' => 1, 'unit_price' => 50000, 'taxable' => false],
        ]])->assertOk()
            ->assertJsonPath('vat_total', '0.00')
            ->assertJsonPath('grand_total', '50000.00')
            ->assertJsonPath('decision', 'AUTO_PASS');

        $this->postJson('/api/v1/invoices/audit-recalculate', ['lines' => [
            ['description' => 'Exempt service', 'quantity' => 1, 'unit_price' => 50000.01, 'taxable' => false],
        ]])->assertOk()->assertJsonPath('decision', 'ESCALATE_WHATSAPP');
    }

    public function test_post_ledger_commits_balanced_entries_and_masks_pii(): void
    {
        Http::fake();

        $response = $this->postJson('/api/v1/invoices/post-ledger', $this->invoicePayload(10000))
            ->assertCreated()
            ->assertJsonPath('status', 'posted')
            ->assertJsonPath('decision', 'AUTO_PASS')
            ->assertJsonPath('escalation_status', null);

        $this->assertMatchesRegularExpression('/^NJM-\d{8}-\d{6}$/', $response->json('reference'));
        $entries = collect($response->json('ledger_entries'));
        $this->assertSame(['10000.00', '500.00', '0.00'], $entries->pluck('debit')->all());
        $this->assertSame(['0.00', '0.00', '10500.00'], $entries->pluck('credit')->all());
        $this->assertSame('10500.00', $response->json('totals.grand_total'));

        $invoice = PurchaseInvoice::sole();
        $this->assertSame('Gulf Supplies, IBAN AE** *** **** **** **** ***', $invoice->supplier_name);
        $this->assertCount(1, $invoice->lineItems);
        Http::assertNothingSent();
    }

    public function test_post_ledger_above_threshold_sends_a_whatsapp_escalation(): void
    {
        config()->set('najem_orchestrator.whatsapp', [
            'token' => 'test-token', 'phone_number_id' => '1234', 'approver' => '+971 50 000 0000', 'graph_version' => 'v21.0',
        ]);
        Http::fake(['graph.facebook.com/*' => Http::response(['messages' => [['id' => 'wamid.1']]])]);

        $this->postJson('/api/v1/invoices/post-ledger', $this->invoicePayload(60000))
            ->assertCreated()
            ->assertJsonPath('status', 'pending_approval')
            ->assertJsonPath('decision', 'ESCALATE_WHATSAPP')
            ->assertJsonPath('escalation_status', 'sent');

        Http::assertSent(function (HttpRequest $request): bool {
            $body = $request['text']['body'] ?? '';

            return str_contains($request->url(), '/v21.0/1234/messages')
                && $request['to'] === '971500000000'
                && str_contains($body, '63,000.00')
                && ! str_contains($body, 'AE070331234567890123456');
        });
    }

    public function test_escalation_without_credentials_is_recorded_not_sent(): void
    {
        Http::fake();

        $this->postJson('/api/v1/invoices/post-ledger', $this->invoicePayload(60000))
            ->assertCreated()
            ->assertJsonPath('escalation_status', 'not_configured');

        Http::assertNothingSent();
    }

    public function test_the_same_invoice_cannot_be_posted_twice(): void
    {
        Http::fake();
        $this->postJson('/api/v1/invoices/post-ledger', $this->invoicePayload(100))->assertCreated();
        $this->postJson('/api/v1/invoices/post-ledger', $this->invoicePayload(100))->assertStatus(409);
        $this->assertSame(1, PurchaseInvoice::count());
    }

    public function test_invalid_trn_is_rejected(): void
    {
        $payload = $this->invoicePayload(100);
        $payload['invoice']['supplier_trn'] = '12345';

        $this->postJson('/api/v1/invoices/post-ledger', $payload)->assertUnprocessable()->assertJsonValidationErrors('invoice.supplier_trn');
    }

    public function test_the_local_model_endpoints_are_gone(): void
    {
        $this->getJson('/api/v1/ollama/health')->assertNotFound();
        $this->postJson('/api/v1/ollama/uae-court', ['prompt' => 'صحيفة دعوى'])->assertNotFound();
    }

    public function test_a_configured_token_is_required(): void
    {
        config()->set('najem_orchestrator.api_token', 'secret-token');

        $this->getJson('/api/v1/orchestrator/catalog')->assertUnauthorized();
        $this->getJson('/api/v1/orchestrator/catalog', ['Authorization' => 'Bearer wrong'])->assertUnauthorized();
        $this->getJson('/api/v1/orchestrator/catalog', ['Authorization' => 'Bearer secret-token'])->assertOk();
    }

    public function test_without_a_token_production_fails_closed(): void
    {
        config()->set('najem_orchestrator.api_token', null);
        $this->app['env'] = 'production';

        $this->getJson('/api/v1/orchestrator/catalog')->assertStatus(503);
    }

    /** @return array<string, mixed> */
    private function invoicePayload(float $unitPrice): array
    {
        return [
            'invoice' => [
                'supplier_name' => 'Gulf Supplies, IBAN AE070331234567890123456',
                'supplier_trn' => '100123456700003',
                'invoice_number' => 'INV-2026-0042',
                'invoice_date' => '2026-12-01',
                'po_reference' => 'PO-7781',
            ],
            'lines' => [
                ['description' => 'Supply of materials', 'quantity' => 1, 'unit_price' => $unitPrice, 'taxable' => true],
            ],
        ];
    }
}
