<?php

namespace Tests\Feature;

use App\Models\PurchaseInvoice;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class SentInvoicesTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        config()->set('najem_orchestrator.whatsapp', ['token' => null, 'phone_number_id' => null, 'approver' => null, 'graph_version' => 'v21.0']);
    }

    private function invoice(User $user, string $number, float $unitPrice, string $description = 'Supply of materials'): array
    {
        return [
            'user_id' => $user->id,
            'invoice' => [
                'supplier_name' => 'Gulf Supplies',
                'supplier_trn' => '100123456700003',
                'invoice_number' => $number,
                'invoice_date' => '2026-12-01',
            ],
            'lines' => [['description' => $description, 'quantity' => 1, 'unit_price' => $unitPrice, 'taxable' => true]],
        ];
    }

    public function test_an_account_lists_only_its_own_sent_invoices_with_their_lines(): void
    {
        [$owner, $other] = User::factory()->count(2)->create();
        $this->postJson('/api/v1/invoices/post-ledger', $this->invoice($owner, 'INV-1', 1000))->assertCreated();
        $this->postJson('/api/v1/invoices/post-ledger', $this->invoice($owner, 'INV-2', 60000))->assertCreated();
        $this->postJson('/api/v1/invoices/post-ledger', $this->invoice($other, 'INV-3', 500))->assertCreated();

        $this->getJson('/api/v1/invoices/mine?user_id='.$owner->id)
            ->assertOk()
            ->assertJsonCount(2, 'invoices')
            ->assertJsonPath('invoices.0.invoice_number', 'INV-2')
            ->assertJsonPath('invoices.0.status', 'pending_approval')
            ->assertJsonPath('invoices.0.grand_total', '63000.00')
            ->assertJsonPath('invoices.1.lines.0.description', 'Supply of materials')
            ->assertJsonPath('invoices.1.lines.0.unit_price', 1000);

        $this->getJson('/api/v1/invoices/mine')->assertOk()->assertJsonCount(0, 'invoices');
    }

    public function test_a_withdrawn_invoice_leaves_the_approval_queue_and_is_sent_again_under_its_reference(): void
    {
        $owner = User::factory()->create();
        $reference = $this->postJson('/api/v1/invoices/post-ledger', $this->invoice($owner, 'INV-9', 60000))->json('reference');

        $this->postJson("/api/v1/invoices/$reference/withdraw", ['user_id' => $owner->id])
            ->assertOk()
            ->assertJsonPath('status', PurchaseInvoice::STATUS_WITHDRAWN)
            ->assertJsonPath('escalation_status', null);
        $this->postJson("/api/v1/admin/invoices/$reference/approve")->assertStatus(409);

        // Posting the same supplier invoice as new is refused while it is being edited.
        $this->postJson('/api/v1/invoices/post-ledger', $this->invoice($owner, 'INV-9', 100))
            ->assertStatus(409)
            ->assertJsonPath('message', fn (string $m) => str_contains($m, 'مسحوبة'));

        $this->putJson("/api/v1/invoices/$reference", $this->invoice($owner, 'INV-9', 2000, 'Corrected quantity'))
            ->assertOk()
            ->assertJsonPath('reference', $reference)
            ->assertJsonPath('status', 'posted')
            ->assertJsonPath('totals.grand_total', '2100.00');

        $invoice = PurchaseInvoice::where('reference', $reference)->firstOrFail();
        $this->assertSame(1, PurchaseInvoice::count());
        $this->assertSame(['Corrected quantity'], $invoice->lineItems->pluck('description')->all());
        $this->assertSame('2100.00', (string) $invoice->grand_total);
    }

    public function test_another_account_cannot_withdraw_edit_or_delete_an_invoice(): void
    {
        [$owner, $other] = User::factory()->count(2)->create();
        $reference = $this->postJson('/api/v1/invoices/post-ledger', $this->invoice($owner, 'INV-5', 1000))->json('reference');

        $this->postJson("/api/v1/invoices/$reference/withdraw", ['user_id' => $other->id])->assertNotFound();
        $this->putJson("/api/v1/invoices/$reference", $this->invoice($other, 'INV-5', 1))->assertNotFound();
        $this->deleteJson("/api/v1/invoices/$reference", ['user_id' => $other->id])->assertNotFound();
        $this->deleteJson("/api/v1/invoices/$reference")->assertNotFound();

        $this->assertSame('posted', PurchaseInvoice::where('reference', $reference)->value('status'));
    }

    public function test_a_deleted_invoice_disappears_but_still_counts_towards_the_monthly_limit(): void
    {
        $owner = User::factory()->create();
        $reference = $this->postJson('/api/v1/invoices/post-ledger', $this->invoice($owner, 'INV-7', 1000))->json('reference');

        $this->deleteJson("/api/v1/invoices/$reference", ['user_id' => $owner->id])->assertOk()->assertJsonPath('deleted', $reference);

        $this->getJson('/api/v1/invoices/mine?user_id='.$owner->id)->assertJsonCount(0, 'invoices');
        $this->assertSame(0, PurchaseInvoice::count());
        $this->assertSame(1, PurchaseInvoice::withTrashed()->where('user_id', $owner->id)->count());
        // The same supplier invoice can be sent again after it is deleted.
        $this->postJson('/api/v1/invoices/post-ledger', $this->invoice($owner, 'INV-7', 1000))->assertCreated();
    }
}
