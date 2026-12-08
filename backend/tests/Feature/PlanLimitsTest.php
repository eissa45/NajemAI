<?php

namespace Tests\Feature;

use App\Models\NajemPlan;
use App\Models\PurchaseInvoice;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class PlanLimitsTest extends TestCase
{
    use RefreshDatabase;

    private const LEGAL = 'صياغة صحيفة دعوى للمحكمة التجارية';

    private const PLAIN = 'تدقيق فواتير الموردين ومطابقة أوامر الشراء';

    private function on(string $slug, ?string $until = null): User
    {
        $user = User::factory()->create();
        $user->forceFill([
            'najem_plan_id' => NajemPlan::query()->where('slug', $slug)->value('id'),
            'najem_plan_until' => $until ?? now()->addMonth()->toDateString(),
        ])->save();

        return $user;
    }

    private function invoice(User $user, int $number, float $price = 100): array
    {
        return [
            'user_id' => $user->id,
            'invoice' => ['supplier_name' => 'Gulf Supplies', 'supplier_trn' => '100000000000003', 'invoice_number' => "INV-$number"],
            'lines' => [['description' => 'Paper', 'quantity' => 1, 'unit_price' => $price, 'taxable' => true]],
        ];
    }

    public function test_a_trial_account_saves_three_workflows_and_a_plan_raises_the_limit(): void
    {
        $user = User::factory()->create();
        foreach (range(1, 3) as $n) {
            $this->postJson('/api/v1/orchestrator/synthesize', ['prompt' => self::PLAIN." $n", 'user_id' => $user->id])->assertCreated();
        }
        $this->postJson('/api/v1/orchestrator/synthesize', ['prompt' => self::PLAIN, 'user_id' => $user->id])
            ->assertStatus(403)->assertJsonPath('limit', 'workflows');

        $this->getJson("/api/v1/account?user_id={$user->id}")->assertOk()
            ->assertJsonPath('usage.tier', 'trial')
            ->assertJsonPath('usage.workflows', ['used' => 3, 'limit' => 3])
            ->assertJsonPath('usage.invoices', ['used' => 0, 'limit' => 5])
            ->assertJsonPath('usage.legal', false);

        $user->forceFill(['najem_plan_id' => NajemPlan::query()->where('slug', 'starter')->value('id'), 'najem_plan_until' => now()->toDateString()])->save();
        $this->postJson('/api/v1/orchestrator/synthesize', ['prompt' => self::PLAIN, 'user_id' => $user->id])->assertCreated();
        $this->getJson("/api/v1/account?user_id={$user->id}")->assertJsonPath('usage.workflows', ['used' => 4, 'limit' => 10]);

        // A plan that ran out yesterday is the trial again.
        $user->forceFill(['najem_plan_until' => now()->subDay()->toDateString()])->save();
        $this->postJson('/api/v1/orchestrator/synthesize', ['prompt' => self::PLAIN, 'user_id' => $user->id])->assertStatus(403);
    }

    public function test_invoices_are_counted_per_account_per_month(): void
    {
        Http::fake();
        $user = User::factory()->create();
        foreach (range(1, 5) as $n) {
            $this->postJson('/api/v1/invoices/post-ledger', $this->invoice($user, $n))->assertCreated();
        }
        $this->postJson('/api/v1/invoices/post-ledger', $this->invoice($user, 6))->assertStatus(403)->assertJsonPath('limit', 'invoices');
        $this->assertSame(5, PurchaseInvoice::query()->where('user_id', $user->id)->count());

        // Another account has its own count, and last month's invoices do not count.
        $this->postJson('/api/v1/invoices/post-ledger', $this->invoice(User::factory()->create(), 7))->assertCreated();
        PurchaseInvoice::query()->where('user_id', $user->id)->update(['created_at' => now()->subMonth()]);
        $this->postJson('/api/v1/invoices/post-ledger', $this->invoice($user, 8))->assertCreated();
    }

    public function test_the_local_legal_model_needs_the_business_plan(): void
    {
        Http::fake(['*/api/generate' => Http::response(['response' => 'نص'])]);
        $starter = $this->on('starter');
        $business = $this->on('business');

        $this->postJson('/api/v1/orchestrator/synthesize', ['prompt' => self::LEGAL, 'user_id' => $starter->id])
            ->assertStatus(403)->assertJsonPath('limit', 'legal');
        $this->postJson('/api/v1/orchestrator/synthesize', ['prompt' => self::PLAIN, 'force_local_ollama' => true, 'user_id' => $starter->id])->assertStatus(403);
        $this->postJson('/api/v1/ollama/uae-court', ['prompt' => self::LEGAL, 'user_id' => $starter->id])->assertStatus(403);
        $chat = ['messages' => [['role' => 'user', 'content' => self::LEGAL]], 'depth' => 'medium', 'mode' => 'chat'];
        $this->postJson('/api/v1/chat', $chat + ['user_id' => $starter->id])->assertStatus(403)->assertJsonPath('limit', 'legal');

        $this->postJson('/api/v1/orchestrator/synthesize', ['prompt' => self::LEGAL, 'user_id' => $business->id])->assertCreated();
        $this->postJson('/api/v1/ollama/uae-court', ['prompt' => self::LEGAL, 'user_id' => $business->id])->assertOk();
        $this->postJson('/api/v1/chat', $chat + ['user_id' => $business->id])->assertOk()->assertJsonPath('legal_context', true);

        // A saved workflow cannot be turned into a legal one on a plan without the model.
        $id = $this->postJson('/api/v1/orchestrator/synthesize', ['prompt' => self::PLAIN, 'user_id' => $starter->id])->json('workflow_id');
        $this->putJson("/api/v1/workflows/{$id}", ['user_id' => $starter->id, 'prompt' => self::LEGAL])->assertStatus(403);
        $this->putJson("/api/v1/workflows/{$id}", ['user_id' => $starter->id, 'name' => 'الموردون'])->assertOk();
    }

    public function test_whatsapp_escalation_is_for_the_enterprise_plan_and_administrators_are_not_limited(): void
    {
        config()->set('najem_orchestrator.whatsapp', ['token' => 't', 'phone_number_id' => '1', 'approver' => '+971500000000', 'graph_version' => 'v21.0']);
        Http::fake(['graph.facebook.com/*' => Http::response(['messages' => [['id' => 'wamid.1']]])]);

        $this->postJson('/api/v1/invoices/post-ledger', $this->invoice($this->on('business'), 1, 60000))
            ->assertCreated()->assertJsonPath('status', 'pending_approval')->assertJsonPath('escalation_status', 'not_configured');
        Http::assertNothingSent();
        $this->postJson('/api/v1/invoices/post-ledger', $this->invoice($this->on('enterprise'), 2, 60000))
            ->assertCreated()->assertJsonPath('escalation_status', 'sent');

        $admin = User::factory()->create();
        $admin->forceFill(['role' => 'admin'])->save();
        foreach (range(1, 4) as $n) {
            $this->postJson('/api/v1/orchestrator/synthesize', ['prompt' => self::PLAIN." $n", 'user_id' => $admin->id])->assertCreated();
        }
        $this->postJson('/api/v1/orchestrator/synthesize', ['prompt' => self::LEGAL, 'user_id' => $admin->id])->assertCreated();
        $this->getJson("/api/v1/account?user_id={$admin->id}")->assertJsonPath('usage.unlimited', true)->assertJsonPath('usage.workflows.limit', null);
    }

    public function test_an_approval_limit_of_zero_means_no_ceiling(): void
    {
        $lines = ['lines' => [['description' => 'Machine', 'quantity' => 1, 'unit_price' => 900000, 'taxable' => true]]];
        $this->postJson('/api/v1/invoices/audit-recalculate', $lines + ['threshold_aed' => 0])->assertOk()->assertJsonPath('decision', 'AUTO_PASS');
        $this->postJson('/api/v1/invoices/audit-recalculate', $lines + ['threshold_aed' => 1000])->assertOk()->assertJsonPath('decision', 'ESCALATE_WHATSAPP');

        $this->postJson('/api/v1/orchestrator/synthesize', ['prompt' => self::PLAIN, 'threshold_aed' => 0])
            ->assertCreated()->assertJsonPath('threshold_aed', 0)->assertJsonPath('stages.3.detail_ar', 'بدون سقف: اعتماد تلقائي لكل المبالغ');
    }
}
