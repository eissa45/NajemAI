<?php

namespace Tests\Feature;

use App\Models\PurchaseInvoice;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class AdminApiTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        // No WhatsApp credentials: escalations are recorded as awaiting manual follow-up.
        config()->set('najem_orchestrator.whatsapp', ['token' => null, 'phone_number_id' => null, 'approver' => null, 'graph_version' => 'v21.0']);
        Http::fake(['127.0.0.1:11434/*' => Http::response(['models' => [['name' => 'uae-court:latest']]])]);
    }

    public function test_overview_counts_invoices_workflows_and_system_state(): void
    {
        $this->postJson('/api/v1/orchestrator/synthesize', ['prompt' => 'أريد تدقيق عقد توريد تجاري وتجهيز صحيفة دعوى للمحكمة'])->assertCreated();
        $this->postJson('/api/v1/orchestrator/synthesize', ['prompt' => 'تدقيق فواتير الموردين ومطابقة أوامر الشراء'])->assertCreated();
        $this->postJson('/api/v1/invoices/post-ledger', $this->invoice('INV-1', 10000))->assertCreated();
        $this->postJson('/api/v1/invoices/post-ledger', $this->invoice('INV-2', 60000))->assertCreated();

        $response = $this->getJson('/api/v1/admin/overview')
            ->assertOk()
            ->assertJsonPath('invoices.count', 2)
            ->assertJsonPath('invoices.by_status.posted.count', 1)
            ->assertJsonPath('invoices.by_status.posted.total', '10500.00')
            ->assertJsonPath('invoices.by_status.pending_approval.count', 1)
            ->assertJsonPath('invoices.by_status.pending_approval.total', '63000.00')
            ->assertJsonPath('invoices.by_status.rejected.count', 0)
            ->assertJsonPath('invoices.escalations.not_configured', 1)
            ->assertJsonPath('workflows.count', 2)
            ->assertJsonPath('workflows.legal', 1)
            ->assertJsonPath('workflows.by_engine.ollama_local', 1)
            ->assertJsonPath('system.catalog_agents', 189)
            ->assertJsonPath('system.whatsapp_configured', false)
            ->assertJsonPath('system.ollama.model', true);

        $this->assertCount(1, $response->json('invoices.pending'));
        $this->assertSame('INV-2', $response->json('invoices.pending.0.invoice_number'));
        $top = $response->json('workflows.top_agents');
        $this->assertNotEmpty($top);
        $this->assertArrayHasKey('name_ar', $top[0]);
        $this->assertNotSame($top[0]['id'], $top[0]['name_ar']);
    }

    public function test_pending_invoice_can_be_approved_once(): void
    {
        $reference = $this->postJson('/api/v1/invoices/post-ledger', $this->invoice('INV-3', 60000))->json('reference');

        $this->postJson("/api/v1/admin/invoices/{$reference}/approve")
            ->assertOk()
            ->assertJsonPath('status', 'posted');
        $this->assertNotNull(PurchaseInvoice::sole()->decided_at);

        $this->postJson("/api/v1/admin/invoices/{$reference}/approve")->assertStatus(409);
        $this->postJson("/api/v1/admin/invoices/{$reference}/reject", ['note' => 'متأخرة'])->assertStatus(409);
    }

    public function test_reject_needs_a_reason_and_masks_it(): void
    {
        $reference = $this->postJson('/api/v1/invoices/post-ledger', $this->invoice('INV-4', 60000))->json('reference');

        $this->postJson("/api/v1/admin/invoices/{$reference}/reject", [])->assertUnprocessable()->assertJsonValidationErrors('note');

        $this->postJson("/api/v1/admin/invoices/{$reference}/reject", ['note' => 'السعر غير متفق عليه، حوّل إلى AE070331234567890123456'])
            ->assertOk()
            ->assertJsonPath('status', 'rejected')
            ->assertJsonPath('decision_note', 'السعر غير متفق عليه، حوّل إلى AE** *** **** **** **** ***');

        // Sending the same supplier invoice again says why it is refused.
        $this->postJson('/api/v1/invoices/post-ledger', $this->invoice('INV-4', 60000))
            ->assertStatus(409)
            ->assertJsonPath('message', 'رفضت الإدارة هذه الفاتورة سابقاً.');
    }

    public function test_posted_invoices_cannot_be_decided(): void
    {
        $reference = $this->postJson('/api/v1/invoices/post-ledger', $this->invoice('INV-5', 100))->json('reference');

        $this->postJson("/api/v1/admin/invoices/{$reference}/reject", ['note' => 'خطأ'])->assertStatus(409);
        $this->postJson('/api/v1/admin/invoices/NJM-20990101-000999/approve')->assertNotFound();
        $this->postJson('/api/v1/admin/invoices/not-a-reference/approve')->assertNotFound();
    }

    public function test_invoice_list_filters_searches_and_shows_detail(): void
    {
        $this->postJson('/api/v1/invoices/post-ledger', $this->invoice('INV-6', 100))->assertCreated();
        $pending = $this->postJson('/api/v1/invoices/post-ledger', $this->invoice('INV-7', 60000))->json('reference');

        $this->getJson('/api/v1/admin/invoices')->assertOk()->assertJsonPath('total', 2);
        $this->getJson('/api/v1/admin/invoices?status=pending_approval')->assertOk()->assertJsonPath('total', 1)->assertJsonPath('data.0.reference', $pending);
        $this->getJson('/api/v1/admin/invoices?q=INV-6')->assertOk()->assertJsonPath('total', 1);
        $this->getJson('/api/v1/admin/invoices?q=%25')->assertOk()->assertJsonPath('total', 0);
        $this->getJson('/api/v1/admin/invoices?status=deleted')->assertUnprocessable();

        $this->getJson("/api/v1/admin/invoices/{$pending}")
            ->assertOk()
            ->assertJsonPath('lines.0.description', 'Supply of materials')
            ->assertJsonCount(3, 'ledger_entries');
    }

    public function test_workflow_list_names_the_agents(): void
    {
        $this->postJson('/api/v1/orchestrator/synthesize', ['prompt' => 'تدقيق فواتير الموردين ومطابقة أوامر الشراء'])->assertCreated();

        $response = $this->getJson('/api/v1/admin/workflows')->assertOk()->assertJsonPath('total', 1);
        $this->assertNotEmpty($response->json('data.0.agents.0.name_ar'));
    }

    public function test_admin_routes_need_the_token_when_one_is_configured(): void
    {
        config()->set('najem_orchestrator.api_token', 'secret-token');

        $this->getJson('/api/v1/admin/overview')->assertUnauthorized();
        $this->getJson('/api/v1/admin/overview', ['Authorization' => 'Bearer secret-token'])->assertOk();
    }

    /** @return array<string, mixed> */
    private function invoice(string $number, float $unitPrice): array
    {
        return [
            'invoice' => [
                'supplier_name' => 'Gulf Supplies',
                'supplier_trn' => '100123456700003',
                'invoice_number' => $number,
                'invoice_date' => '2026-12-01',
            ],
            'lines' => [
                ['description' => 'Supply of materials', 'quantity' => 1, 'unit_price' => $unitPrice, 'taxable' => true],
            ],
        ];
    }
}
